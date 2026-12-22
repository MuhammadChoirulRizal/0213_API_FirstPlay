const express = require('express');
const db = require('../db/pool');
const { authenticateJWT, requireRole } = require('../middleware/auth');
const { isValidUuid } = require('../utils/validation');

const router = express.Router();

// GET /api/movies (Read + Search + Filter Kategori - REQ-20, REQ-23)
router.get('/', authenticateJWT, async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const categoryId = String(req.query.category_id || '').trim();
    const genre = String(req.query.genre || '').trim();
    const ratingUsia = String(req.query.rating_usia || '').trim().toUpperCase();
    const status = String(req.query.status_tayang || '').trim().toUpperCase();

    const params = [];
    const clauses = [];

    if (q) {
      params.push(`%${q}%`);
      clauses.push(
        `(LOWER(m.judul) LIKE LOWER($${params.length}) OR LOWER(m.sinopsis) LIKE LOWER($${params.length}))`
      );
    }
    if (categoryId) {
      if (!isValidUuid(categoryId)) {
        return res.status(400).json({ success: false, message: 'ID kategori tidak valid' });
      }
      params.push(categoryId);
      clauses.push(`m.id_category = $${params.length}`);
    }
    if (['SU', '13+', '17+'].includes(ratingUsia)) {
      params.push(ratingUsia);
      clauses.push(`m.rating_usia = $${params.length}`);
    }
    if (status === 'AKTIF' || status === 'NONAKTIF') {
      params.push(status);
      clauses.push(`m.status_tayang = $${params.length}`);
    } else if (req.user.role === 'CUSTOMER' && req.query.include_inactive !== 'true') {
      // Customer secara default melihat katalog aktif; dapat memfilter jika diminta
      clauses.push(`m.status_tayang = 'AKTIF'`);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const result = await db.query(
      `SELECT m.id_movie, m.judul, m.sinopsis, m.durasi_menit, m.id_category,
              c.nama AS category_nama, m.poster_url, m.rating_usia, m.status_tayang,
              m.metadata, m.created_at, m.updated_at
       FROM movies m
       JOIN categories c ON c.id_category = m.id_category
       ${whereSql}
       ORDER BY m.created_at DESC`,
      params
    );

    let rows = result.rows;
    if (genre && genre.toLowerCase() !== 'semua') {
      const gLower = genre.toLowerCase();
      rows = rows.filter((r) => {
        const metaGenre = String((r.metadata && r.metadata.genre) || '').toLowerCase();
        return metaGenre.includes(gLower);
      });
    }

    return res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticateJWT, async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID film tidak valid' });
    }
    const result = await db.query(
      `SELECT m.id_movie, m.judul, m.sinopsis, m.durasi_menit, m.id_category,
              c.nama AS category_nama, m.poster_url, m.rating_usia, m.status_tayang,
              m.metadata, m.created_at, m.updated_at
       FROM movies m
       JOIN categories c ON c.id_category = m.id_category
       WHERE m.id_movie = $1`,
      [req.params.id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Film tidak ditemukan' });
    }
    return res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

// POST /api/movies (REQ-19)
router.post('/', authenticateJWT, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const {
      judul,
      sinopsis,
      durasi_menit: durasiMenit,
      id_category: idCategory,
      poster_url: posterUrl,
      rating_usia: ratingUsia,
      status_tayang: statusTayang,
      metadata,
    } = req.body || {};

    if (!judul || !String(judul).trim()) {
      return res.status(400).json({ success: false, message: 'Judul film wajib diisi' });
    }
    if (!sinopsis || !String(sinopsis).trim()) {
      return res.status(400).json({ success: false, message: 'Sinopsis wajib diisi' });
    }
    const durasi = Number(durasiMenit);
    if (!Number.isInteger(durasi) || durasi <= 0) {
      return res.status(400).json({ success: false, message: 'Durasi menit harus angka > 0' });
    }
    if (!idCategory) {
      return res.status(400).json({ success: false, message: 'Kategori wajib dipilih' });
    }

    const catCheck = await db.query('SELECT id_category FROM categories WHERE id_category = $1', [
      idCategory,
    ]);
    if (catCheck.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Kategori tidak ditemukan' });
    }

    const validRating = ['SU', '13+', '17+'].includes(ratingUsia) ? ratingUsia : 'SU';
    const validStatus = statusTayang === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF';
    const safeMeta =
      metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};

    const inserted = await db.query(
      `INSERT INTO movies (judul, sinopsis, durasi_menit, id_category, poster_url, rating_usia, status_tayang, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       RETURNING id_movie, judul, sinopsis, durasi_menit, id_category, poster_url, rating_usia, status_tayang, metadata, created_at, updated_at`,
      [
        String(judul).trim(),
        String(sinopsis).trim(),
        durasi,
        idCategory,
        String(posterUrl || '').trim(),
        validRating,
        validStatus,
        JSON.stringify(safeMeta),
      ]
    );

    return res.status(201).json({
      success: true,
      message: 'Film berhasil ditambahkan',
      data: inserted.rows[0],
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/movies/:id (REQ-21)
router.put('/:id', authenticateJWT, requireRole('ADMIN'), async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID film tidak valid' });
    }
    const existing = await db.query('SELECT * FROM movies WHERE id_movie = $1', [req.params.id]);
    if (existing.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Film tidak ditemukan' });
    }
    const current = existing.rows[0];

    const {
      judul,
      sinopsis,
      durasi_menit: durasiMenit,
      id_category: idCategory,
      poster_url: posterUrl,
      rating_usia: ratingUsia,
      status_tayang: statusTayang,
      metadata,
    } = req.body || {};

    const nextDurasi = durasiMenit !== undefined ? Number(durasiMenit) : Number(current.durasi_menit);
    if (!Number.isInteger(nextDurasi) || nextDurasi <= 0) {
      return res.status(400).json({ success: false, message: 'Durasi menit harus angka > 0' });
    }

    const nextCat = idCategory || current.id_category;
    if (nextCat !== current.id_category) {
      const catCheck = await db.query('SELECT id_category FROM categories WHERE id_category = $1', [
        nextCat,
      ]);
      if (catCheck.rowCount === 0) {
        return res.status(404).json({ success: false, message: 'Kategori tidak ditemukan' });
      }
    }

    const validRating =
      ratingUsia && ['SU', '13+', '17+'].includes(ratingUsia) ? ratingUsia : current.rating_usia;
    const validStatus =
      statusTayang && ['AKTIF', 'NONAKTIF'].includes(statusTayang)
        ? statusTayang
        : current.status_tayang;
    const nextMeta =
      metadata && typeof metadata === 'object' && !Array.isArray(metadata)
        ? metadata
        : current.metadata;

    const updated = await db.query(
      `UPDATE movies
       SET judul = $1,
           sinopsis = $2,
           durasi_menit = $3,
           id_category = $4,
           poster_url = $5,
           rating_usia = $6,
           status_tayang = $7,
           metadata = $8::jsonb,
           updated_at = NOW()
       WHERE id_movie = $9
       RETURNING id_movie, judul, sinopsis, durasi_menit, id_category, poster_url, rating_usia, status_tayang, metadata, created_at, updated_at`,
      [
        judul ? String(judul).trim() : current.judul,
        sinopsis ? String(sinopsis).trim() : current.sinopsis,
        nextDurasi,
        nextCat,
        posterUrl !== undefined ? String(posterUrl).trim() : current.poster_url,
        validRating,
        validStatus,
        JSON.stringify(nextMeta || {}),
        req.params.id,
      ]
    );

    return res.json({
      success: true,
      message: 'Film berhasil diperbarui',
      data: updated.rows[0],
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/movies/:id (REQ-22 - Tolak jika ada booking aktif)
router.delete('/:id', authenticateJWT, requireRole('ADMIN'), async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID film tidak valid' });
    }
    const found = await db.query('SELECT id_movie FROM movies WHERE id_movie = $1', [req.params.id]);
    if (found.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Film tidak ditemukan' });
    }

    const activeBooking = await db.query(
      `SELECT id_booking FROM bookings
       WHERE id_movie = $1 AND status_booking IN ('MENUNGGU', 'DIKONFIRMASI')
       LIMIT 1`,
      [req.params.id]
    );
    if (activeBooking.rowCount > 0) {
      return res.status(409).json({
        success: false,
        message: 'Film tidak dapat dihapus karena masih memiliki booking aktif',
      });
    }

    const anyBooking = await db.query('SELECT id_booking FROM bookings WHERE id_movie = $1 LIMIT 1', [
      req.params.id,
    ]);
    if (anyBooking.rowCount > 0) {
      await db.query(
        `UPDATE movies SET status_tayang = 'NONAKTIF', updated_at = NOW() WHERE id_movie = $1`,
        [req.params.id]
      );
      return res.json({
        success: true,
        message: 'Film memiliki riwayat booking lama sehingga status diubah menjadi NONAKTIF',
      });
    }

    await db.query('DELETE FROM movies WHERE id_movie = $1', [req.params.id]);
    return res.json({ success: true, message: 'Film berhasil dihapus' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
