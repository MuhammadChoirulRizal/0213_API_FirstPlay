const db = require('../db/pool');
const { verifyAccessToken } = require('../utils/jwt');

async function authenticateJWT(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Token autentikasi tidak ditemukan',
      });
    }
    const token = authHeader.slice(7).trim();
    const payload = verifyAccessToken(token);
    if (!payload || payload.type !== 'access') {
      return res.status(401).json({
        success: false,
        message: 'Token tidak valid',
      });
    }

    const result = await db.query(
      'SELECT id_user, nama, email, no_telepon, role, status_akun, metadata FROM users WHERE id_user = $1',
      [payload.sub]
    );
    if (result.rowCount === 0) {
      return res.status(401).json({
        success: false,
        message: 'Akun tidak ditemukan',
      });
    }
    const user = result.rows[0];
    if (user.status_akun !== 'AKTIF') {
      return res.status(403).json({
        success: false,
        message: 'Akun nonaktif. Hubungi Admin.',
      });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: 'Access Token tidak valid atau kedaluwarsa',
    });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak: peran tidak memiliki izin untuk aksi ini',
      });
    }
    next();
  };
}

module.exports = {
  authenticateJWT,
  requireRole,
};
