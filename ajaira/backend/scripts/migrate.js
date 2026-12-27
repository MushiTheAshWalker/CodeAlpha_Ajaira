// Applies database/schema.sql once, then every database/migrations/*.sql once, in name order.
const fs = require('fs'), path = require('path');
const mysql = require('mysql2/promise');
const env = require('../config/env');
async function migrate() {
  const uri = await require('./compat').usableDatabase(env);
  const c = await mysql.createConnection({ uri, ...env.dbOptions, multipleStatements: true });
  await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(190) PRIMARY KEY, applied_at DATETIME DEFAULT CURRENT_TIMESTAMP)');
  const root = path.join(__dirname, '../../database');
  const files = [['schema.sql', path.join(root, 'schema.sql')], ...fs.readdirSync(path.join(root, 'migrations')).filter(f => f.endsWith('.sql')).sort().map(f => [f, path.join(root, 'migrations', f)])];
  for (const [name, file] of files) {
    const [done] = await c.query('SELECT 1 FROM schema_migrations WHERE name=?', [name]);
    if (done.length) continue;
    await c.query(fs.readFileSync(file, 'utf8'));
    await c.query('INSERT INTO schema_migrations (name) VALUES (?)', [name]);
    console.log('applied', name);
  }
  await c.end();
  console.log('database is up to date');
}
module.exports = migrate;
if (require.main === module) migrate().catch(e => { console.error(require('./explain')(e)); process.exit(1); });
