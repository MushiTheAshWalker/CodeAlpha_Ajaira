const http = require('http');
// On your own computer: prepare the database before anything connects to it (this may update .env).
if (process.env.NODE_ENV !== 'production') {
  try { require('child_process').execFileSync(process.execPath, [require('path').join(__dirname, 'scripts/migrate.js')], { stdio: 'inherit' }); }
  catch { process.exit(1); }
}
const app = require('./app');
const env = require('./config/env');
const db = require('./config/db');
const sockets = require('./sockets');

const server = http.createServer(app);
sockets(server);
const explain = require('./scripts/explain');

// On your own computer: if the port is taken (often an earlier copy still running), use the next one.
function listen(port, triesLeft) {
  const failed = e => {
    server.removeListener('listening', ready);
    if (e.code === 'EADDRINUSE' && !env.prod && triesLeft > 0) {
      console.log(`Port ${port} is busy, trying ${port + 1}…`);
      return listen(port + 1, triesLeft - 1);
    }
    console.error(e.code === 'EADDRINUSE' ? `\nPort ${port} is already in use.\n` : e);
    process.exit(1);
  };
  const ready = () => {
    server.removeListener('error', failed);
    if (env.prod) return console.log(`AJAIRA running on port ${port}`);
    console.log(`\nAJAIRA is running. Open  http://localhost:${port}\nKeep this window open. Press Ctrl+C to stop.\n`);
    if (process.env.OPEN_BROWSER === '1') openBrowser(`http://localhost:${port}`);
  };
  server.once('error', failed);
  server.once('listening', ready);
  server.listen(port);
}
function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  require('child_process').spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

// Housekeeping: expired sessions, tokens and stories.
const media = require('./services/media');
async function sweep() {
  const old = await db.q('SELECT public_id FROM stories WHERE expires_at<UTC_TIMESTAMP()');
  await db.q('DELETE FROM stories WHERE expires_at<UTC_TIMESTAMP()');
  media.remove(old.map(s => s.public_id));
  await db.q("UPDATE users SET status='active', suspended_until=NULL WHERE status='suspended' AND suspended_until<UTC_TIMESTAMP()");
  for (const t of ['user_sessions', 'password_reset_tokens', 'email_verification_tokens']) await db.q(`DELETE FROM ${t} WHERE expires_at<UTC_TIMESTAMP()`);
}
async function start() {
  listen(env.port, 10);
  setInterval(() => sweep().catch(console.error), 600e3).unref();
  sweep().catch(e => console.error('sweep:', e.message));
}
start().catch(e => { console.error(explain(e)); process.exit(1); });
process.on('SIGTERM', () => server.close(() => db.pool.end().then(() => process.exit(0))));
