const mysql = require('mysql2/promise');
const env = require('./env');
const pool = mysql.createPool({ uri: env.db, ...env.dbOptions, connectionLimit: 10, namedPlaceholders: true, decimalNumbers: true, timezone: 'Z', charset: 'utf8mb4', dateStrings: false });
pool.pool.on('connection', c => c.query("SET time_zone = '+00:00'"));

const wrap = conn => ({
  async q(sql, params) { const [rows] = await conn.query(sql, params); return rows; },
  async one(sql, params) { const [rows] = await conn.query(sql, params); return rows[0] || null; }
});
async function tx(work) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(wrap(conn));
    await conn.commit();
    return result;
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
}
module.exports = { pool, tx, ...wrap(pool) };
