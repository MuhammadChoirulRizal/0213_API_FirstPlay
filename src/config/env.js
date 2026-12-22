const dotenv = require('dotenv');
dotenv.config();

module.exports = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/firstplay',
  dbSsl: process.env.DB_SSL === 'true',
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET || 'firstplay_dev_access_secret_2026',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || 'firstplay_dev_refresh_secret_2026',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  bookingModifyCutoffMinutes: Number(process.env.BOOKING_MODIFY_CUTOFF_MINUTES || 120),
};
