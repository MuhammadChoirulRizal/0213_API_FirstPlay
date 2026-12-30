const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { randomUUID } = require('crypto'); // <-- Bawaan Node.js untuk generate UUID unik
const db = require('../db/pool');
const {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  hashToken,
  getRefreshExpiresAt,
} = require('../utils/jwt');
const { authenticateJWT } = require('../middleware/auth');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Terlalu banyak percobaan autentikasi. Coba lagi nanti.' },
});

function sanitizeUser(row) {
  return {
    id_user: row.id_user,
    nama: row.nama,
    email: row.email,
    no_telepon: row.no_telepon,
    role: row.role,
    status_akun: row.status_akun,
    metadata: row.metadata || {},
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// POST /api/auth/register (REQ-1)
router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const { nama, email, password, no_telepon, metadata } = req.body || {};

    if (!nama || !String(nama).trim()) {
      return res.status(400).json({ success: false, message: 'Nama wajib diisi' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
      return res.status(400).json({ success: false, message: 'Format email tidak valid' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ success: false, message: 'Password minimal 6 karakter' });
    }
    if (!no_telepon || String(no_telepon).trim().length < 8) {
      return res.status(400).json({ success: false, message: 'Nomor telepon tidak valid' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const existing = await db.query('SELECT id_user FROM users WHERE LOWER(email) = $1', [cleanEmail]);
    if (existing.rowCount > 0) {
      return res.status(409).json({ success: false, message: 'Email sudah terdaftar' });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const safeMetadata = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
    
    // 1. Generate id_user unik menggunakan randomUUID()
    const idUser = randomUUID();

    // 2. Sertakan id_user dan $1 ke dalam query INSERT
    // 2. Sertakan id_user, created_at, dan updated_at ke dalam query INSERT
    const created = await db.query(
      `INSERT INTO users (id_user, nama, email, no_telepon, password_hash, role, status_akun, metadata, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'CUSTOMER', 'AKTIF', $6::jsonb, NOW(), NOW())
       RETURNING id_user, nama, email, no_telepon, role, status_akun, metadata, created_at, updated_at`,
      [idUser, String(nama).trim(), cleanEmail, String(no_telepon).trim(), passwordHash, JSON.stringify(safeMetadata)]
    );

    const user = created.rows[0];
    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);

    await db.query(
      `INSERT INTO refresh_tokens (id_user, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id_user, hashToken(refreshToken), getRefreshExpiresAt()]
    );

    return res.status(201).json({
      success: true,
      message: 'Registrasi berhasil',
      data: {
        access_token: accessToken,
        refresh_token: refreshToken,
        user: sanitizeUser(user),
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login (REQ-2, REQ-5)
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { email, identifier, password } = req.body || {};
    const loginId = String(email || identifier || '').trim();

    if (!loginId || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email/No. HP dan password wajib diisi',
      });
    }

    const found = await db.query(
      `SELECT id_user, nama, email, no_telepon, password_hash, role, status_akun, metadata, created_at, updated_at
       FROM users
       WHERE LOWER(email) = LOWER($1) OR no_telepon = $1
       LIMIT 1`,
      [loginId]
    );

    if (found.rowCount === 0) {
      return res.status(401).json({ success: false, message: 'Email atau password salah' });
    }

    const user = found.rows[0];
    if (user.status_akun !== 'AKTIF') {
      return res.status(403).json({ success: false, message: 'Akun Anda sedang nonaktif' });
    }

    const match = await bcrypt.compare(String(password), user.password_hash);
    if (!match) {
      return res.status(401).json({ success: false, message: 'Email atau password salah' });
    }

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);

    await db.query(
      `INSERT INTO refresh_tokens (id_user, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id_user, hashToken(refreshToken), getRefreshExpiresAt()]
    );

    return res.json({
      success: true,
      message: 'Login berhasil',
      data: {
        access_token: accessToken,
        refresh_token: refreshToken,
        user: sanitizeUser(user),
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/refresh (REQ-7 - Rotasi Refresh Token)
router.post('/refresh', async (req, res, next) => {
  try {
    const { refresh_token: refreshToken } = req.body || {};
    if (!refreshToken) {
      return res.status(400).json({ success: false, message: 'Refresh Token wajib disertakan' });
    }

    let decoded;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch (_err) {
      return res.status(401).json({ success: false, message: 'Refresh Token tidak valid atau kedaluwarsa' });
    }

    if (!decoded || decoded.type !== 'refresh') {
      return res.status(401).json({ success: false, message: 'Refresh Token tidak valid' });
    }

    const oldHash = hashToken(refreshToken);

    const rotated = await db.withTransaction(async (client) => {
      const tokenRes = await client.query(
        `SELECT id_token, id_user, expires_at, revoked_at
         FROM refresh_tokens
         WHERE token_hash = $1`,
        [oldHash]
      );

      if (tokenRes.rowCount === 0) {
        return { error: 401, message: 'Refresh Token tidak dikenali' };
      }
      const record = tokenRes.rows[0];
      if (record.revoked_at || new Date(record.expires_at) <= new Date()) {
        return { error: 401, message: 'Refresh Token sudah dicabut atau kedaluwarsa' };
      }

      const userRes = await client.query(
        `SELECT id_user, nama, email, no_telepon, role, status_akun, metadata, created_at, updated_at
         FROM users WHERE id_user = $1`,
        [record.id_user]
      );
      if (userRes.rowCount === 0 || userRes.rows[0].status_akun !== 'AKTIF') {
        return { error: 401, message: 'Akun tidak aktif atau tidak ditemukan' };
      }

      const user = userRes.rows[0];
      // Revoke old token (rotation)
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE id_token = $1',
        [record.id_token]
      );

      const newAccess = signAccessToken(user);
      const newRefresh = signRefreshToken(user);
      await client.query(
        `INSERT INTO refresh_tokens (id_user, token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [user.id_user, hashToken(newRefresh), getRefreshExpiresAt()]
      );

      return {
        access_token: newAccess,
        refresh_token: newRefresh,
        user: sanitizeUser(user),
      };
    });

    if (rotated.error) {
      return res.status(rotated.error).json({ success: false, message: rotated.message });
    }

    return res.json({
      success: true,
      message: 'Token berhasil diperbarui',
      data: rotated,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout (REQ-4 - Pencabutan Refresh Token)
router.post('/logout', authenticateJWT, async (req, res, next) => {
  try {
    const { refresh_token: refreshToken } = req.body || {};
    if (refreshToken) {
      await db.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND id_user = $2',
        [hashToken(refreshToken), req.user.id_user]
      );
    } else {
      await db.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE id_user = $1 AND revoked_at IS NULL',
        [req.user.id_user]
      );
    }
    return res.json({ success: true, message: 'Logout berhasil dan token dicabut' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;