// A database called "ajaira" may already hold tables from something else (or an older attempt).
// We never alter those: on your own computer we switch to a fresh database next to it.
const fs = require('fs'), path = require('path');
const mysql = require('mysql2/promise');

// { table: [column, ...] } as written in database/schema.sql
function expected() {
  const sql = fs.readFileSync(path.join(__dirname, '../../database/schema.sql'), 'utf8').replace(/--.*$/gm, '');
  const tables = {};
  for (const [, name, body] of sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)\s*\(([\s\S]*?)\)[^;()]*;/g)) {
    const parts = []; let depth = 0, quoted = false, cur = '';
    for (const ch of body) {
      if (ch === "'") quoted = !quoted;
      else if (!quoted && ch === '(') depth++;
      else if (!quoted && ch === ')') depth--;
      if (ch === ',' && !depth && !quoted) { parts.push(cur); cur = ''; } else cur += ch;
    }
    parts.push(cur);
    tables[name] = parts.map(p => p.trim().split(/[\s(]+/)[0].replace(/`/g, ''))
      .filter(w => w && !/^(PRIMARY|UNIQUE|INDEX|KEY|FOREIGN|CONSTRAINT|CHECK|FULLTEXT)$/i.test(w));
  }
  return tables;
}

// Returns a list of reasons why the current database cannot be used (empty = fine).
async function problems(c) {
  const [rows] = await c.query(`SELECT TABLE_NAME t, COLUMN_NAME c, IS_NULLABLE n, COLUMN_DEFAULT d, EXTRA e
    FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE()`);
  const found = [];
  for (const [table, cols] of Object.entries(expected())) {
    const have = rows.filter(r => r.t.toLowerCase() === table);
    if (!have.length) continue;
    const names = new Set(have.map(r => r.c.toLowerCase()));
    for (const col of cols) if (!names.has(col.toLowerCase())) found.push(`${table}.${col} is missing`);
    for (const r of have) if (!cols.includes(r.c) && r.n === 'NO' && r.d === null && !r.e) found.push(`${table}.${r.c} is unexpected`);
  }
  return found;
}

// Picks a usable database and remembers it in .env. Returns the address to use.
async function usableDatabase(env) {
  const first = await mysql.createConnection({ uri: env.db, ...env.dbOptions });
  try {
    const found = await problems(first);
    if (!found.length) return env.db;
    const url = new URL(env.db), name = decodeURIComponent(url.pathname.slice(1));
    const envFile = path.join(__dirname, '../../.env');
    const hint = `The database "${name}" has tables that do not match AJAIRA (${found.slice(0, 3).join(', ')}).`;
    if (env.prod || !fs.existsSync(envFile)) throw new Error(`${hint} Point DATABASE_URL at an empty database.`);
    for (const candidate of [`${name}_app`, `${name}_app2`, `${name}_app3`]) {
      await first.query('CREATE DATABASE IF NOT EXISTS ?? CHARACTER SET utf8mb4', [candidate]);
      url.pathname = '/' + candidate;
      const next = await mysql.createConnection({ uri: url.href, ...env.dbOptions });
      const bad = await problems(next);
      await next.end();
      if (bad.length) continue;
      const text = fs.readFileSync(envFile, 'utf8').replace(/^DATABASE_URL=.*$/m, () => 'DATABASE_URL=' + url.href);
      fs.writeFileSync(envFile, text);
      console.log(`\n${hint}\nIt was left untouched. AJAIRA now uses a new database: "${candidate}".\n`);
      return url.href;
    }
    throw new Error(`${hint} Put an empty database name at the end of DATABASE_URL in .env.`);
  } finally { await first.end(); }
}
module.exports = { usableDatabase, expected };
