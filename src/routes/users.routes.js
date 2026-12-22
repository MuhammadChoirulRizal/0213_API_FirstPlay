const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db/pool');
const { authenticateJWT, requireRole } = require('../middleware/auth');
const { isValidUuid } = require('../utils/validation');

const router = express.Router();

const USER_PUBLIC_COLS =
  'id_user, nama, email, no_telepon, role, status_akun, metadata, created_at, updated_at';

// GET /api/users/me (REQ-2)
router.get('/me', authenticateJWT, async (req, res, next) => {
  try {
    const result = await db.query(`SELECT ${USER_PUBLIC_COLS} FROM users WHERE id_user = $1`, [
      req.user.id_user,
    ]);
    return res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

// PUT /api/users/me (REQ-3 - Update profil & metadata)
router.put('/me', authenticateJWT, async (req, res, next) => {
  try {
    const { nama, no_telepon, metadata } = req.body || {};
    if (!nama || !String(nama).trim()) {
      return res.status(400).json({ success: false, message: 'Nama tidak boleh kosong' });
    }
    const safeMetadata =
      metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
    const nextPhone =
      no_telepon && String(no_telepon).trim() ? String(no_telepon).trim() : req.user.no_telepon;

    const updated = await db.query(
      `UPDATE users
       SET nama = $1,
           no_telepon = $2,
           metadata = $3::jsonb,
           updated_at = NOW()
       WHERE id_user = $4
       RETURNING ${USER_PUBLIC_COLS}`,
      [String(nama).trim(), nextPhone, JSON.stringify(safeMetadata), req.user.id_user]
    );
    return res.json({
      success: true,
      message: 'Profil berhasil diperbarui',
      data: updated.rows[0],
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/users/me/password (REQ-3 - Ganti password dengan validasi password lama)
router.put('/me/password', authenticateJWT, async (req, res, next) => {
  try {
    const { old_password: oldPassword, new_password: newPassword } = req.body || {};
    if (!oldPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Password lama dan password baru wajib diisi',
      });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password baru minimal 6 karakter',
      });
    }

    const found = await db.query('SELECT password_hash FROM users WHERE id_user = $1', [
      req.user.id_user,
    ]);
    const validOld = await bcrypt.compare(String(oldPassword), found.rows[0].password_hash);
    if (!validOld) {
      return res.status(400).json({ success: false, message: 'Password lama tidak sesuai' });
    }

    const newHash = await bcrypt.hash(String(newPassword), 10);
    await db.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id_user = $2', [
      newHash,
      req.user.id_user,
    ]);
    return res.json({ success: true, message: 'Password berhasil diperbarui' });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/users/me (REQ-4 - Soft delete akun sendiri + revoke tokens)
router.delete('/me', authenticateJWT, async (req, res, next) => {
  try {
    await db.withTransaction(async (client) => {
      await client.query(
        `UPDATE users SET status_akun = 'NONAKTIF', updated_at = NOW() WHERE id_user = $1`,
        [req.user.id_user]
      );
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE id_user = $1 AND revoked_at IS NULL',
        [req.user.id_user]
      );
    });
    return res.json({ success: true, message: 'Akun berhasil dinonaktifkan' });
  } catch (err) {
    next(err);
  }
});

// Admin CRUDS: GET /api/users & Search (REQ-10, REQ-13, REQ-5)
router.get('/', authenticateJWT, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const role = String(req.query.role || '').trim().toUpperCase();
    const params = [];
    const clauses = [];

    if (q) {
      params.push(`%${q}%`);
      clauses.push(`(LOWER(nama) LIKE LOWER($${params.length}) OR LOWER(email) LIKE LOWER($${params.length}))`);
    }
    if (role === 'ADMIN' || role === 'CUSTOMER') {
      params.push(role);
      clauses.push(`role = $${params.length}`);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const result = await db.query(
      `SELECT ${USER_PUBLIC_COLS} FROM users ${whereSql} ORDER BY created_at DESC`,
      params
    );
    return res.json({ success: true, data: result.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/search', authenticateJWT, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const result = await db.query(
      `SELECT ${USER_PUBLIC_COLS}
       FROM users
       WHERE LOWER(nama) LIKE LOWER($1) OR LOWER(email) LIKE LOWER($1)
       ORDER BY nama ASC`,
      [`%${q}%`]
    );
    return res.json({ success: true, data: result.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticateJWT, requireRole('ADMIN'), async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID user tidak valid' });
    }
    const result = await db.query(`SELECT ${USER_PUBLIC_COLS} FROM users WHERE id_user = $1`, [
      req.params.id,
    ]);
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'User tidak ditemukan' });
    }
    return res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

// POST /api/users (REQ-9)
router.post('/', authenticateJWT, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const { nama, email, no_telepon, password, role, status_akun, metadata } = req.body || {};
    if (!nama || !email || !password || !no_telepon) {
      return res.status(400).json({
        success: false,
        message: 'Nama, email, no telepon, dan password wajib diisi',
      });
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const validRole = role === 'ADMIN' ? 'ADMIN' : 'CUSTOMER';
    const validStatus = status_akun === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF';
    const safeMetadata =
      metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};

    const dup = await db.query('SELECT id_user FROM users WHERE LOWER(email) = $1', [cleanEmail]);
    if (dup.rowCount > 0) {
      return res.status(409).json({ success: false, message: 'Email sudah digunakan' });
    }

    const hash = await bcrypt.hash(String(password), 10);
    const inserted = await db.query(
      `INSERT INTO users (nama, email, no_telepon, password_hash, role, status_akun, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       RETURNING ${USER_PUBLIC_COLS}`,
      [
        String(nama).trim(),
        cleanEmail,
        String(no_telepon).trim(),
        hash,
        validRole,
        validStatus,
        JSON.stringify(safeMetadata),
      ]
    );
    return res.status(201).json({
      success: true,
      message: 'User berhasil ditambahkan',
      data: inserted.rows[0],
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/users/:id (REQ-11)
router.put('/:id', authenticateJWT, requireRole('ADMIN'), async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID user tidak valid' });
    }
    const { nama, no_telepon, role, status_akun, password, metadata } = req.body || {};
    const existingRes = await db.query('SELECT * FROM users WHERE id_user = $1', [req.params.id]);
    if (existingRes.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'User tidak ditemukan' });
    }
    const current = existingRes.rows[0];

    const nextRole = role && ['ADMIN', 'CUSTOMER'].includes(role) ? role : current.role;
    const nextStatus =
      status_akun && ['AKTIF', 'NONAKTIF'].includes(status_akun)
        ? status_akun
        : current.status_akun;
    const nextMeta =
      metadata && typeof metadata === 'object' && !Array.isArray(metadata)
        ? metadata
        : current.metadata;
    const nextPassHash = password && String(password).length >= 6
      ? await bcrypt.hash(String(password), 10)
      : current.password_hash;

    const updated = await db.query(
      `UPDATE users
       SET nama = $1,
           no_telepon = $2,
           role = $3,
           status_akun = $4,
           password_hash = $5,
           metadata = $6::jsonb,
           updated_at = NOW()
       WHERE id_user = $7
       RETURNING ${USER_PUBLIC_COLS}`,
      [
        nama ? String(nama).trim() : current.nama,
        no_telepon ? String(no_telepon).trim() : current.no_telepon,
        nextRole,
        nextStatus,
        nextPassHash,
        JSON.stringify(nextMeta || {}),
        req.params.id,
      ]
    );

    if (nextStatus === 'NONAKTIF') {
      await db.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE id_user = $1 AND revoked_at IS NULL',
        [req.params.id]
      );
    }

    return res.json({
      success: true,
      message: 'Data user berhasil diperbarui',
      data: updated.rows[0],
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/users/:id (REQ-12 - Cegah hapus akun sendiri)
router.delete('/:id', authenticateJWT, requireRole('ADMIN'), async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'ID user tidak valid' });
    }
    if (req.params.id === req.user.id_user) {
      return res.status(400).json({
        success: false,
        message: 'Tidak dapat menghapus atau menonaktifkan akun yang sedang digunakan sendiri',
      });
    }

    const found = await db.query('SELECT id_user FROM users WHERE id_user = $1', [req.params.id]);
    if (found.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'User tidak ditemukan' });
    }

    const bookingRef = await db.query('SELECT id_booking FROM bookings WHERE id_user = $1 LIMIT 1', [
      req.params.id,
    ]);
    if (bookingRef.rowCount > 0) {
      await db.query(
        `UPDATE users SET status_akun = 'NONAKTIF', updated_at = NOW() WHERE id_user = $1`,
        [req.params.id]
      );
      await db.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE id_user = $1 AND revoked_at IS NULL',
        [req.params.id]
      );
      return res.json({
        success: true,
        message: 'User memiliki riwayat booking sehingga dinonaktifkan (soft delete)',
      });
    }

    await db.query('DELETE FROM users WHERE id_user = $1', [req.params.id]);
    return res.json({ success: true, message: 'User berhasil dihapus' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
