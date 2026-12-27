// One-command local setup: npm run setup
// Asks for your MySQL root password, creates the database, writes .env, then prepares everything.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), readline = require('readline');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '../..');
const ask = q => new Promise(resolve => { const r = readline.createInterface({ input: process.stdin, output: process.stdout }); r.question(q, a => { r.close(); resolve(a); }); });
const run = file => execFileSync(process.execPath, [path.join(root, file)], { cwd: root, stdio: 'inherit' });

(async () => {
  const envFile = path.join(root, '.env');
  const mysql = require('mysql2/promise');
  const current = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
  const saved = current.match(/^DATABASE_URL=(.*)$/m)?.[1].trim();

  // Connects to the server (not a particular database) and creates the database if it is missing.
  async function prepare({ host, port, user, password, database }) {
    const c = await mysql.createConnection({ host, port, user, password, allowPublicKeyRetrieval: true });
    await c.query('CREATE DATABASE IF NOT EXISTS ?? CHARACTER SET utf8mb4', [database]);
    await c.end();
  }
  let working = false;
  if (saved) {
    try {
      const u = new URL(saved);
      await prepare({ host: u.hostname, port: Number(u.port) || 3306, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1) || 'ajaira' });
      working = true;
      console.log('Existing .env works.');
    } catch (e) {
      if (e.code === 'ECONNREFUSED') throw e;
      console.log('The database settings in .env do not work, so let us enter them again.');
    }
  }
  if (!working) {
    const user = process.env.MYSQL_USER || 'root';
    const port = Number(process.env.MYSQL_PORT) || 3306;
    let password = process.env.MYSQL_PASSWORD;
    for (let attempt = 1; ; attempt++) {
      const typed = password ?? await ask(`Type the password for MySQL user "${user}" and press Enter (it will be visible): `);
      try { await prepare({ host: '127.0.0.1', port, user, password: typed, database: 'ajaira' }); password = typed; break; }
      catch (e) {
        if (e.code !== 'ER_ACCESS_DENIED_ERROR' || process.env.MYSQL_PASSWORD !== undefined || attempt === 3) throw e;
        console.log('That password was not accepted. Try again.');
      }
    }
    const url = `mysql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@127.0.0.1:${port}/ajaira`;
    let text = current || fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    text = /^DATABASE_URL=/m.test(text) ? text.replace(/^DATABASE_URL=.*$/m, () => 'DATABASE_URL=' + url) : text + '\nDATABASE_URL=' + url + '\n';
    text = text.replace(/^JWT_SECRET=\s*$/m, () => 'JWT_SECRET=' + crypto.randomBytes(48).toString('hex'));
    fs.writeFileSync(envFile, text);
    console.log('.env saved.');
  }
  run('backend/scripts/vendor.js');
  run('backend/scripts/migrate.js');
  run('database/seeds/dev.js');
  console.log('\nSetup finished. Start the site with: npm start');
})().catch(e => { console.error(e.status !== undefined ? '\nSetup stopped. Read the message above.' : require('./explain')(e)); process.exit(1); });
