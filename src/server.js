const env = require('./config/env');
const app = require('./app');
const { seedInitialData } = require('./db/initDb');

async function start() {
  try {
    if (process.env.AUTO_INIT_DB === 'true') {
      await seedInitialData();
    }
    app.listen(env.port, () => {
      console.log(`FirstPlay REST API berjalan di port ${env.port}`);
    });
  } catch (err) {
    console.error('Gagal menjalankan server:', err);
    process.exit(1);
  }
}

start();
