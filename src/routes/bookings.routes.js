const express = require('express');
const db = require('../db/pool');
const env = require('../config/env');
const { authenticateJWT, requireRole } = require('../middleware/auth');
const { isValidUuid } = require('../utils/validation');
const {
  toOperationalMinutes,
  formatClock,
  isMultipleOf30,
  intervalsOverlap,
  parseSeats,
  generateBookingCode,
  getIndonesianDayName,
  buildDailySlots,
  calculateBookingTotal,
} = require('../utils/schedule');

const router = express.Router();

function extractRoomsFromCategory(cat) {
  const meta = cat.metadata || {};
  const list = Array.isArray(meta.ruangan_list) && meta.ruangan_list.length > 0
    ? meta.ruangan_list
    : [cat.nama];
  const detailMap = meta.ruangan_detail && typeof meta.ruangan_detail === 'object' ? meta.ruangan_detail : {};

  return list.map((roomName) => {
    const rDetail = detailMap[roomName] || {};
    return {
      nama_ruang: roomName,
      id_category: cat.id_category,
      category_nama: cat.nama,
      kapasitas: Number(rDetail.kapasitas || cat.kapasitas),
      harga_per_kursi: Number(cat.harga_per_kursi),
      harga_per_jam: Number(meta.harga_per_jam || 0),
      fasilitas: rDetail.fasilitas || meta.fasilitas || '-',
      aturan_rokok: rDetail.aturan_rokok || meta.aturan_rokok || 'NON-SMOKING',
      jam_buka: rDetail.jam_buka || meta.jam_buka || '10:00',
      jam_tutup: rDetail.jam_tutup || meta.jam_tutup || '03:00',
    };
  });
}

function getBookingInterval(bookingRow) {
  const startMin = toOperationalMinutes(String(bookingRow.jam_tayang).slice(0, 5));
  const meta = bookingRow.metadata || {};
  const durasi = Number(meta.durasi_menit || 60);
  return {
    startMin: startMin ?? 600,
    endMin: (startMin ?? 600) + durasi,
  };
}

function formatDateOnly(val) {
  if (!val) return '';
  if (val instanceof Date) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(val).slice(0, 10);
}

function normalizeBookingRow(b) {
  if (!b) return b;
  return {
    ...b,
    tanggal_tayang: formatDateOnly(b.tanggal_tayang),
    jam_tayang: String(b.jam_tayang || '').slice(0, 5),
  };
}

function isBeforeCutoff(tanggalTayang, jamTayang) {
  const dateStr = formatDateOnly(tanggalTayang);
  const timeStr = String(jamTayang).slice(0, 5);
  const opMin = toOperationalMinutes(timeStr);
  if (opMin === null) return true;

  const base = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(base.getTime())) return true;
  const showDateTime = new Date(base.getTime() + opMin * 60 * 1000);
  const diffMinutes = (showDateTime.getTime() - Date.now()) / (60 * 1000);
  // Jika tanggal masih di masa depan atau melebihi batas waktu cutoff (misal 120 menit)
  return diffMinutes >= env.bookingModifyCutoffMinutes;
}

// GET /api/bookings/schedule-board?date=YYYY-MM-DD&category_id=...&room=...&exclude_booking_id=... (REQ-34, REQ-38)
router.get('/schedule-board', authenticateJWT, async (req, res, next) => {
  try {
    const date = String(req.query.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const categoryId = String(req.query.category_id || '').trim();
    const roomQuery = String(req.query.room || '').trim().toLowerCase();
    const excludeBookingId = String(req.query.exclude_booking_id || '').trim();

    const catParams = [];
    let catWhere = '';
    if (categoryId) {
      if (!isValidUuid(categoryId)) {
        return res.status(400).json({ success: false, message: 'ID kategori tidak valid' });
      }
      catParams.push(categoryId);
      catWhere = 'WHERE id_category = $1';
    }
    const catRes = await db.query(
      `SELECT id_category, nama, deskripsi, kapasitas, harga_per_kursi, metadata
       FROM categories ${catWhere} ORDER BY nama ASC`,
      catParams
    );

    let rooms = [];
    for (const cat of catRes.rows) {
      rooms = rooms.concat(extractRoomsFromCategory(cat));
    }
    if (roomQuery) {
      rooms = rooms.filter((r) => r.nama_ruang.toLowerCase().includes(roomQuery));
    }

    const bookingParams = [date];
    let excludeClause = '';
    if (excludeBookingId && isValidUuid(excludeBookingId)) {
      bookingParams.push(excludeBookingId);
      excludeClause = ` AND id_booking <> $${bookingParams.length}`;
    }

    const bookingsRes = await db.query(
      `SELECT id_booking, kode_booking, id_category, nama_ruang, tanggal_tayang, jam_tayang,
              nomor_kursi, status_booking, metadata
       FROM bookings
       WHERE tanggal_tayang = $1 AND status_booking <> 'DIBATALKAN'${excludeClause}`,
      bookingParams
    );

    const timeSlots = buildDailySlots('10:00', '03:30');

    const roomColumns = rooms.map((room) => {
      const roomOpen = toOperationalMinutes(room.jam_buka) ?? 600;
      let roomClose = toOperationalMinutes(room.jam_tutup) ?? 1620;
      if (roomClose <= roomOpen) roomClose += 1440;

      const roomBookings = bookingsRes.rows.filter(
        (b) => b.nama_ruang.toLowerCase() === room.nama_ruang.toLowerCase()
      );

      const slots = timeSlots.map((slot) => {
        const slotStart = slot.op_minutes;
        const slotEnd = slotStart + 30;
        const inOperational = slotStart >= roomOpen && slotEnd <= roomClose;

        if (!inOperational) {
          return {
            slot_time: slot.slot_time,
            op_minutes: slotStart,
            status: 'MAINTENANCE',
            occupied_seats: [],
          };
        }

        const overlapping = roomBookings.filter((b) => {
          const iv = getBookingInterval(b);
          return intervalsOverlap(slotStart, slotEnd, iv.startMin, iv.endMin);
        });

        const occupiedSeats = [];
        overlapping.forEach((b) => {
          parseSeats(b.nomor_kursi).forEach((s) => {
            if (!occupiedSeats.includes(s)) occupiedSeats.push(s);
          });
        });

        return {
          slot_time: slot.slot_time,
          op_minutes: slotStart,
          status: overlapping.length > 0 ? 'TERPESAN' : 'TERSEDIA',
          occupied_seats: occupiedSeats,
        };
      });

      return {
        ...room,
        slots,
      };
    });

    return res.json({
      success: true,
      data: {
        date,
        hari: getIndonesianDayName(date),
        time_slots: timeSlots.map((s) => s.slot_time),
        rooms: roomColumns,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/bookings/stats (Admin Dashboard KPI)
router.get('/stats', authenticateJWT, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const today = String(req.query.date || new Date().toISOString().slice(0, 10)).slice(0, 10);

    const [usersRes, moviesRes, allBookingsRes, recentRes] = await Promise.all([
      db.query(`SELECT COUNT(*) AS total FROM users WHERE status_akun = 'AKTIF'`),
      db.query(`SELECT COUNT(*) AS total FROM movies`),
      db.query(
        `SELECT tanggal_tayang, total_harga, status_booking, status_pembayaran
         FROM bookings`
      ),
      db.query(
        `SELECT b.id_booking, b.kode_booking, b.id_user, u.nama AS user_nama, u.email AS user_email,
                b.id_movie, m.judul AS movie_judul, b.id_category, c.nama AS category_nama,
                b.nama_ruang, b.tanggal_tayang, b.jam_tayang, b.nomor_kursi, b.jumlah_kursi,
                b.total_harga, b.status_booking, b.status_pembayaran, b.metadata, b.created_at, b.updated_at
         FROM bookings b
         JOIN users u ON u.id_user = b.id_user
         JOIN movies m ON m.id_movie = b.id_movie
         JOIN categories c ON c.id_category = b.id_category
         ORDER BY b.created_at DESC
         LIMIT 10`
      ),
    ]);

    const todayRows = allBookingsRes.rows.filter(
      (b) => formatDateOnly(b.tanggal_tayang) === today && b.status_booking !== 'DIBATALKAN'
    );
    const todayRevenue = todayRows.reduce((acc, b) => acc + Number(b.total_harga || 0), 0);

    return res.json({
      success: true,
      data: {
        total_users: Number(usersRes.rows[0].total || 0),
        today_bookings: todayRows.length,
        total_bookings: allBookingsRes.rowCount,
        today_revenue: todayRevenue,
        total_movies: Number(moviesRes.rows[0].total || 0),
        recent_bookings: recentRes.rows.map(normalizeBookingRow),
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/bookings (Read & Search - REQ-25, REQ-28)
router.get('/', authenticateJWT, async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const status = String(req.query.status || '').trim().toUpperCase();

    const params = [];
    const clauses = [];

    if (req.user.role !== 'ADMIN') {
      params.push(req.user.id_user);
      clauses.push(`b.id_user = $${params.length}`);
    }
    if (status && ['MENUNGGU', 'DIKONFIRMASI', 'DIBATALKAN'].includes(status)) {
      params.push(status);
      clauses.push(`b.status_booking = $${params.length}`);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const result = await db.query(
      `SELECT b.id_booking, b.kode_booking, b.id_user, u.nama AS user_nama, u.email AS user_email,
              b.id_movie, m.judul AS movie_judul, m.poster_url AS movie_poster,
              b.id_category, c.nama AS category_nama,
              b.nama_ruang, b.tanggal_tayang, b.jam_tayang, b.nomor_kursi, b.jumlah_kursi,
              b.total_harga, b.status_booking, b.status_pembayaran, b.metadata, b.created_at, b.updated_at
       FROM bookings b
       JOIN users u ON u.id_user = b.id_user
       JOIN movies m ON m.id_movie = b.id_movie
       JOIN categories c ON c.id_category = b.id_category
       ${whereSql}
       ORDER BY b.created_at DESC`,
      params
    );

    let rows = result.rows.map(normalizeBookingRow);
    if (q) {
      rows = rows.filter((b) => {
        return (
          String(b.kode_booking || '').toLowerCase().includes(q) ||
          String(b.user_nama || '').toLowerCase().includes(q) ||
          String(b.user_email || '').toLowerCase().includes(q) ||
          String(b.nama_ruang || '').toLowerCase().includes(q) ||
          String(b.tanggal_tayang || '').toLowerCase().includes(q) ||
          String(b.status_booking || '').toLowerCase().includes(q) ||
          String(b.movie_judul || '').toLowerCase().includes(q)
        );
      });
    }

    return res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/bookings/:id
router.get('/:id', authenticateJWT, async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID booking tidak valid' });
    }
    const result = await db.query(
      `SELECT b.id_booking, b.kode_booking, b.id_user, u.nama AS user_nama, u.email AS user_email,
              b.id_movie, m.judul AS movie_judul, m.poster_url AS movie_poster,
              b.id_category, c.nama AS category_nama, c.harga_per_kursi, c.kapasitas,
              c.metadata AS category_metadata,
              b.nama_ruang, b.tanggal_tayang, b.jam_tayang, b.nomor_kursi, b.jumlah_kursi,
              b.total_harga, b.status_booking, b.status_pembayaran, b.metadata, b.created_at, b.updated_at
       FROM bookings b
       JOIN users u ON u.id_user = b.id_user
       JOIN movies m ON m.id_movie = b.id_movie
       JOIN categories c ON c.id_category = b.id_category
       WHERE b.id_booking = $1`,
      [req.params.id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Booking tidak ditemukan' });
    }
    const booking = result.rows[0];
    if (req.user.role !== 'ADMIN' && booking.id_user !== req.user.id_user) {
      return res.status(403).json({ success: false, message: 'Akses ditolak untuk pesanan ini' });
    }
    return res.json({ success: true, data: normalizeBookingRow(booking) });
  } catch (err) {
    next(err);
  }
});

// POST /api/bookings (REQ-24, REQ-35, REQ-36, REQ-37 - Transaksi Atomik & Anti Double Booking)
router.post('/', authenticateJWT, async (req, res, next) => {
  try {
    const {
      id_user: bodyUserId,
      id_movie: idMovie,
      id_category: idCategory,
      nama_ruang: namaRuangRaw,
      tanggal_tayang: tanggalTayangRaw,
      jam_tayang: jamTayangRaw,
      jam_selesai: jamSelesaiRaw,
      nomor_kursi: nomorKursiRaw,
      metadata,
    } = req.body || {};

    const targetUserId = req.user.role === 'ADMIN' && bodyUserId ? bodyUserId : req.user.id_user;
    const namaRuang = String(namaRuangRaw || '').trim();
    const tanggalTayang = String(tanggalTayangRaw || '').trim().slice(0, 10);
    const jamTayang = String(jamTayangRaw || '').trim().slice(0, 5);
    const jamSelesai = String(jamSelesaiRaw || (metadata && metadata.jam_selesai) || '').trim().slice(0, 5);

    if (!idMovie || !idCategory || !namaRuang || !tanggalTayang || !jamTayang || !jamSelesai) {
      return res.status(400).json({
        success: false,
        message: 'Movie, kategori, ruangan, tanggal, jam mulai, dan jam selesai wajib diisi',
      });
    }

    const startMin = toOperationalMinutes(jamTayang);
    let endMin = toOperationalMinutes(jamSelesai);
    if (startMin === null || endMin === null) {
      return res.status(400).json({ success: false, message: 'Format jam harus HH:mm' });
    }
    if (!isMultipleOf30(startMin) || !isMultipleOf30(endMin)) {
      return res.status(400).json({
        success: false,
        message: 'Jam mulai dan selesai harus kelipatan 30 menit',
      });
    }
    if (endMin <= startMin) {
      return res.status(400).json({
        success: false,
        message: 'Jam selesai harus lebih besar dari jam mulai',
      });
    }
    if (startMin < 600 || endMin > 1680) {
      return res.status(400).json({
        success: false,
        message: 'Slot jam harus berada dalam rentang operasional 10:00–03:30',
      });
    }

    const durasiMenit = endMin - startMin;
    const seats = parseSeats(nomorKursiRaw);
    const uniqueSeats = [...new Set(seats)];
    if (uniqueSeats.length === 0) {
      return res.status(400).json({ success: false, message: 'Minimal 1 kursi harus dipilih' });
    }

    const result = await db.withTransaction(async (client) => {
      const catRes = await client.query('SELECT * FROM categories WHERE id_category = $1', [
        idCategory,
      ]);
      if (catRes.rowCount === 0) {
        return { error: 404, message: 'Kategori ruangan tidak ditemukan' };
      }
      const category = catRes.rows[0];

      const roomsInCat = extractRoomsFromCategory(category);
      const matchedRoom = roomsInCat.find(
        (r) => r.nama_ruang.toLowerCase() === namaRuang.toLowerCase()
      );
      if (!matchedRoom) {
        return {
          error: 400,
          message: `Ruangan ${namaRuang} tidak terdaftar pada kategori ${category.nama}`,
        };
      }

      if (uniqueSeats.length > matchedRoom.kapasitas) {
        return {
          error: 400,
          message: `Jumlah kursi (${uniqueSeats.length}) melebihi kapasitas ruangan (${matchedRoom.kapasitas})`,
        };
      }

      const movieRes = await client.query(
        'SELECT id_movie, status_tayang FROM movies WHERE id_movie = $1',
        [idMovie]
      );
      if (movieRes.rowCount === 0) {
        return { error: 404, message: 'Film tidak ditemukan' };
      }
      if (movieRes.rows[0].status_tayang !== 'AKTIF') {
        return { error: 400, message: 'Film sedang tidak aktif tayang' };
      }

      // Lock & cek bentrok ruangan + slot jam pada tanggal yang sama
      const existingBookings = await client.query(
        `SELECT id_booking, jam_tayang, nomor_kursi, metadata
         FROM bookings
         WHERE tanggal_tayang = $1
           AND LOWER(nama_ruang) = LOWER($2)
           AND status_booking <> 'DIBATALKAN'
         FOR UPDATE`,
        [tanggalTayang, matchedRoom.nama_ruang]
      );

      for (const b of existingBookings.rows) {
        const iv = getBookingInterval(b);
        if (intervalsOverlap(startMin, endMin, iv.startMin, iv.endMin)) {
          return {
            error: 409,
            message: `Ruangan ${matchedRoom.nama_ruang} sudah terpesan pada slot ${formatClock(
              iv.startMin
            )}–${formatClock(iv.endMin)}`,
          };
        }
      }

      const totalHarga = calculateBookingTotal(category, uniqueSeats.length, durasiMenit);
      const kodeBooking = generateBookingCode(tanggalTayang);
      const safeMeta =
        metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? { ...metadata } : {};

      safeMeta.hari = safeMeta.hari || getIndonesianDayName(tanggalTayang);
      safeMeta.jam_selesai = formatClock(endMin);
      safeMeta.jam_selesai_operasional = endMin >= 1440 ? `${Math.floor(endMin / 60)}:${String(endMin % 60).padStart(2, '0')}` : formatClock(endMin);
      safeMeta.durasi_menit = durasiMenit;
      safeMeta.fasilitas = matchedRoom.fasilitas;
      safeMeta.aturan_rokok = matchedRoom.aturan_rokok;

      const inserted = await client.query(
        `INSERT INTO bookings (
           kode_booking, id_user, id_movie, id_category, nama_ruang,
           tanggal_tayang, jam_tayang, nomor_kursi, jumlah_kursi, total_harga,
           status_booking, status_pembayaran, metadata
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'MENUNGGU', 'BELUM_BAYAR', $11::jsonb)
         RETURNING *`,
        [
          kodeBooking,
          targetUserId,
          idMovie,
          idCategory,
          matchedRoom.nama_ruang,
          tanggalTayang,
          formatClock(startMin),
          uniqueSeats.join(','),
          uniqueSeats.length,
          totalHarga,
          JSON.stringify(safeMeta),
        ]
      );

      return { booking: inserted.rows[0] };
    });

    if (result.error) {
      return res.status(result.error).json({ success: false, message: result.message });
    }

    return res.status(201).json({
      success: true,
      message: 'Booking berhasil dibuat',
      data: normalizeBookingRow(result.booking),
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/bookings/:id (REQ-26, REQ-37 - Reschedule, ubah kursi, konfirmasi & status pembayaran)
router.put('/:id', authenticateJWT, async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID booking tidak valid' });
    }
    const body = req.body || {};
    const result = await db.withTransaction(async (client) => {
      const existingRes = await client.query('SELECT * FROM bookings WHERE id_booking = $1 FOR UPDATE', [
        req.params.id,
      ]);
      if (existingRes.rowCount === 0) {
        return { error: 404, message: 'Booking tidak ditemukan' };
      }
      const current = existingRes.rows[0];

      if (req.user.role !== 'ADMIN' && current.id_user !== req.user.id_user) {
        return { error: 403, message: 'Anda tidak berhak mengubah pesanan ini' };
      }
      if (req.user.role !== 'ADMIN' && current.status_booking === 'DIBATALKAN') {
        return { error: 400, message: 'Pesanan yang sudah dibatalkan tidak dapat diubah' };
      }

      const scheduleChanged =
        (body.id_category && body.id_category !== current.id_category) ||
        (body.nama_ruang && body.nama_ruang !== current.nama_ruang) ||
        (body.tanggal_tayang && formatDateOnly(body.tanggal_tayang) !== formatDateOnly(current.tanggal_tayang)) ||
        (body.jam_tayang && String(body.jam_tayang).slice(0, 5) !== String(current.jam_tayang).slice(0, 5)) ||
        (body.jam_selesai && body.jam_selesai !== (current.metadata && current.metadata.jam_selesai));

      if (req.user.role !== 'ADMIN' && scheduleChanged && !isBeforeCutoff(current.tanggal_tayang, current.jam_tayang)) {
        return {
          error: 400,
          message: `Perubahan jadwal hanya diizinkan minimal ${env.bookingModifyCutoffMinutes} menit sebelum waktu tayang`,
        };
      }

      const nextCatId = body.id_category || current.id_category;
      const catRes = await client.query('SELECT * FROM categories WHERE id_category = $1', [
        nextCatId,
      ]);
      if (catRes.rowCount === 0) {
        return { error: 404, message: 'Kategori ruangan tidak ditemukan' };
      }
      const category = catRes.rows[0];

      const nextRoomName = body.nama_ruang ? String(body.nama_ruang).trim() : current.nama_ruang;
      const roomsInCat = extractRoomsFromCategory(category);
      const matchedRoom = roomsInCat.find(
        (r) => r.nama_ruang.toLowerCase() === nextRoomName.toLowerCase()
      );
      if (!matchedRoom) {
        return { error: 400, message: `Ruangan ${nextRoomName} tidak valid untuk kategori ini` };
      }

      const nextDate = body.tanggal_tayang
        ? formatDateOnly(body.tanggal_tayang)
        : formatDateOnly(current.tanggal_tayang);
      const nextStartStr = body.jam_tayang
        ? String(body.jam_tayang).slice(0, 5)
        : String(current.jam_tayang).slice(0, 5);
      const currentMeta = current.metadata || {};
      const nextEndStr = body.jam_selesai
        ? String(body.jam_selesai).slice(0, 5)
        : String((body.metadata && body.metadata.jam_selesai) || currentMeta.jam_selesai || '');

      const startMin = toOperationalMinutes(nextStartStr);
      const endMin = nextEndStr
        ? toOperationalMinutes(nextEndStr)
        : (startMin ?? 600) + Number(currentMeta.durasi_menit || 60);

      if (startMin === null || endMin === null || !isMultipleOf30(startMin) || !isMultipleOf30(endMin) || endMin <= startMin) {
        return { error: 400, message: 'Rentang slot jam (kelipatan 30 menit) tidak valid' };
      }
      const durasiMenit = endMin - startMin;

      const seats = body.nomor_kursi ? parseSeats(body.nomor_kursi) : parseSeats(current.nomor_kursi);
      const uniqueSeats = [...new Set(seats)];
      if (uniqueSeats.length === 0 || uniqueSeats.length > matchedRoom.kapasitas) {
        return {
          error: 400,
          message: `Jumlah kursi harus antara 1 dan ${matchedRoom.kapasitas}`,
        };
      }

      // Cek bentrok dengan booking lain
      const others = await client.query(
        `SELECT id_booking, jam_tayang, metadata
         FROM bookings
         WHERE tanggal_tayang = $1
           AND LOWER(nama_ruang) = LOWER($2)
           AND status_booking <> 'DIBATALKAN'
           AND id_booking <> $3
         FOR UPDATE`,
        [nextDate, matchedRoom.nama_ruang, req.params.id]
      );

      for (const b of others.rows) {
        const iv = getBookingInterval(b);
        if (intervalsOverlap(startMin, endMin, iv.startMin, iv.endMin)) {
          return {
            error: 409,
            message: `Slot ${formatClock(startMin)}–${formatClock(endMin)} bentrok dengan booking lain`,
          };
        }
      }

      const nextStatusBooking =
        req.user.role === 'ADMIN' &&
        body.status_booking &&
        ['MENUNGGU', 'DIKONFIRMASI', 'DIBATALKAN'].includes(body.status_booking)
          ? body.status_booking
          : body.status_booking === 'DIBATALKAN'
            ? 'DIBATALKAN'
            : current.status_booking;

      const nextStatusPembayaran =
        req.user.role === 'ADMIN' &&
        body.status_pembayaran &&
        ['BELUM_BAYAR', 'LUNAS'].includes(body.status_pembayaran)
          ? body.status_pembayaran
          : current.status_pembayaran;

      const totalHarga = calculateBookingTotal(category, uniqueSeats.length, durasiMenit);

      const mergedMeta = {
        ...currentMeta,
        ...(body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
          ? body.metadata
          : {}),
        hari: getIndonesianDayName(nextDate),
        jam_selesai: formatClock(endMin),
        durasi_menit: durasiMenit,
        fasilitas: matchedRoom.fasilitas,
        aturan_rokok: matchedRoom.aturan_rokok,
      };

      const updated = await client.query(
        `UPDATE bookings
         SET id_category = $1,
             nama_ruang = $2,
             tanggal_tayang = $3,
             jam_tayang = $4,
             nomor_kursi = $5,
             jumlah_kursi = $6,
             total_harga = $7,
             status_booking = $8,
             status_pembayaran = $9,
             metadata = $10::jsonb,
             updated_at = NOW()
         WHERE id_booking = $11
         RETURNING *`,
        [
          nextCatId,
          matchedRoom.nama_ruang,
          nextDate,
          formatClock(startMin),
          uniqueSeats.join(','),
          uniqueSeats.length,
          totalHarga,
          nextStatusBooking,
          nextStatusPembayaran,
          JSON.stringify(mergedMeta),
          req.params.id,
        ]
      );

      return { booking: updated.rows[0] };
    });

    if (result.error) {
      return res.status(result.error).json({ success: false, message: result.message });
    }
    return res.json({
      success: true,
      message: 'Booking berhasil diperbarui',
      data: normalizeBookingRow(result.booking),
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/bookings/:id (REQ-27 - Customer: soft delete DIBATALKAN; Admin: hard delete)
// DELETE /api/bookings/:id (Customer/Admin: batalkan jika mode=cancel, atau hapus permanen jika tombol Hapus ditekan)
router.delete('/:id', authenticateJWT, async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID booking tidak valid' });
    }
    const found = await db.query('SELECT * FROM bookings WHERE id_booking = $1', [req.params.id]);
    if (found.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Booking tidak ditemukan' });
    }
    const booking = found.rows[0];

    // Pastikan hanya pemilik booking atau admin yang bisa mengakses
    if (req.user.role !== 'ADMIN' && booking.id_user !== req.user.id_user) {
      return res.status(403).json({ success: false, message: 'Akses ditolak' });
    }

    // Jika mode = 'cancel', ubah status menjadi DIBATALKAN
    if (req.query.mode === 'cancel') {
      const cancelled = await db.query(
        `UPDATE bookings
         SET status_booking = 'DIBATALKAN', updated_at = NOW()
         WHERE id_booking = $1
         RETURNING *`,
        [req.params.id]
      );
      return res.json({
        success: true,
        message: 'Pesanan berhasil dibatalkan',
        data: normalizeBookingRow(cancelled.rows[0]),
      });
    }

    // Jika bukan mode cancel (artinya tombol Hapus ditekan oleh Customer/Admin), hapus permanen dari database
    await db.query('DELETE FROM bookings WHERE id_booking = $1', [req.params.id]);
    return res.json({
      success: true,
      message: 'Data booking berhasil dihapus permanen',
    });
  } catch (err) {
    next(err);
  }
});
module.exports = router;
