const { Pool } = require('pg');
const env = require('../config/env');

let activePool = null;

function getPool() {
  if (!activePool) {
    activePool = new Pool({
      connectionString: env.databaseUrl,
      ssl: env.dbSsl ? { rejectUnauthorized: false } : false,
    });
  }
  return activePool;
}

function setPool(customPool) {
  activePool = customPool;
}

async function query(text, params = []) {
  return getPool().query(text, params);
}

async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  getPool,
  setPool,
  query,
  withTransaction,
};
