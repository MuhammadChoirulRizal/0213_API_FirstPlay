const express = require('express');
const db = require('../db/pool');
const { authenticateJWT, requireRole } = require('../middleware/auth');
const { isValidUuid } = require('../utils/validation');

const router = express.Router();

// GET /api/categories (Read & Search - REQ-15, REQ-18)
router.get('/', authenticateJWT, async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const params = [];
    let whereSql = '';
    if (q) {
      params.push(`%${q}%`);
      whereSql = 'WHERE LOWER(nama) LIKE LOWER($1) OR LOWER(deskripsi) LIKE LOWER($1)';
    }
    const result = await db.query(
      `SELECT id_category, nama, deskripsi, kapasitas, harga_per_kursi, metadata, created_at, updated_at
       FROM categories ${whereSql} ORDER BY nama ASC`,
      params
    );
    return res.json({ success: true, data: result.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticateJWT, async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID kategori tidak valid' });
    }
    const result = await db.query(
      `SELECT id_category, nama, deskripsi, kapasitas, harga_per_kursi, metadata, created_at, updated_at
       FROM categories WHERE id_category = $1`,
      [req.params.id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Kategori tidak ditemukan' });
    }
    return res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

// POST /api/categories (REQ-14)
router.post('/', authenticateJWT, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const { nama, deskripsi, kapasitas, harga_per_kursi, metadata } = req.body || {};
    if (!nama || !String(nama).trim()) {
      return res.status(400).json({ success: false, message: 'Nama kategori wajib diisi' });
    }
    const cap = Number(kapasitas);
    const price = Number(harga_per_kursi);
    if (!Number.isInteger(cap) || cap <= 0) {
      return res.status(400).json({ success: false, message: 'Kapasitas harus bilangan bulat > 0' });
    }
    if (!Number.isFinite(price) || price < 0) {
      return res.status(400).json({ success: false, message: 'Harga per kursi tidak valid' });
    }

    const cleanName = String(nama).trim();
    const dup = await db.query('SELECT id_category FROM categories WHERE LOWER(nama) = LOWER($1)', [
      cleanName,
    ]);
    if (dup.rowCount > 0) {
      return res.status(409).json({ success: false, message: 'Nama kategori sudah ada' });
    }

    const safeMeta =
      metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};

    const inserted = await db.query(
      `INSERT INTO categories (nama, deskripsi, kapasitas, harga_per_kursi, metadata)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING id_category, nama, deskripsi, kapasitas, harga_per_kursi, metadata, created_at, updated_at`,
      [cleanName, String(deskripsi || '').trim(), cap, Math.round(price), JSON.stringify(safeMeta)]
    );

    return res.status(201).json({
      success: true,
      message: 'Kategori berhasil ditambahkan',
      data: inserted.rows[0],
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/categories/:id (REQ-16)
router.put('/:id', authenticateJWT, requireRole('ADMIN'), async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID kategori tidak valid' });
    }
    const existing = await db.query('SELECT * FROM categories WHERE id_category = $1', [
      req.params.id,
    ]);
    if (existing.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Kategori tidak ditemukan' });
    }
    const current = existing.rows[0];
    const { nama, deskripsi, kapasitas, harga_per_kursi, metadata } = req.body || {};

    const nextName = nama ? String(nama).trim() : current.nama;
    if (nextName.toLowerCase() !== current.nama.toLowerCase()) {
      const dup = await db.query(
        'SELECT id_category FROM categories WHERE LOWER(nama) = LOWER($1) AND id_category <> $2',
        [nextName, req.params.id]
      );
      if (dup.rowCount > 0) {
        return res.status(409).json({ success: false, message: 'Nama kategori sudah digunakan' });
      }
    }

    const nextCap = kapasitas !== undefined ? Number(kapasitas) : Number(current.kapasitas);
    const nextPrice =
      harga_per_kursi !== undefined ? Number(harga_per_kursi) : Number(current.harga_per_kursi);
    if (!Number.isInteger(nextCap) || nextCap <= 0) {
      return res.status(400).json({ success: false, message: 'Kapasitas tidak valid' });
    }
    if (!Number.isFinite(nextPrice) || nextPrice < 0) {
      return res.status(400).json({ success: false, message: 'Harga per kursi tidak valid' });
    }

    const nextMeta =
      metadata && typeof metadata === 'object' && !Array.isArray(metadata)
        ? metadata
        : current.metadata;

    const updated = await db.query(
      `UPDATE categories
       SET nama = $1,
           deskripsi = $2,
           kapasitas = $3,
           harga_per_kursi = $4,
           metadata = $5::jsonb,
           updated_at = NOW()
       WHERE id_category = $6
       RETURNING id_category, nama, deskripsi, kapasitas, harga_per_kursi, metadata, created_at, updated_at`,
      [
        nextName,
        deskripsi !== undefined ? String(deskripsi).trim() : current.deskripsi,
        nextCap,
        Math.round(nextPrice),
        JSON.stringify(nextMeta || {}),
        req.params.id,
      ]
    );

    return res.json({
      success: true,
      message: 'Kategori berhasil diperbarui',
      data: updated.rows[0],
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/categories/:id (REQ-17 - Tolak jika ada film atau booking terkait)
router.delete('/:id', authenticateJWT, requireRole('ADMIN'), async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID kategori tidak valid' });
    }
    const found = await db.query('SELECT id_category FROM categories WHERE id_category = $1', [
      req.params.id,
    ]);
    if (found.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Kategori tidak ditemukan' });
    }

    const moviesRef = await db.query('SELECT id_movie FROM movies WHERE id_category = $1 LIMIT 1', [
      req.params.id,
    ]);
    if (moviesRef.rowCount > 0) {
      return res.status(409).json({
        success: false,
        message: 'Kategori tidak dapat dihapus karena masih digunakan oleh data film',
      });
    }

    const bookingsRef = await db.query(
      'SELECT id_booking FROM bookings WHERE id_category = $1 LIMIT 1',
      [req.params.id]
    );
    if (bookingsRef.rowCount > 0) {
      return res.status(409).json({
        success: false,
        message: 'Kategori tidak dapat dihapus karena masih memiliki riwayat booking',
      });
    }

    await db.query('DELETE FROM categories WHERE id_category = $1', [req.params.id]);
    return res.json({ success: true, message: 'Kategori berhasil dihapus' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
