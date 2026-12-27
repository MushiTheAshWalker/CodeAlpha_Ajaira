// Netlify build step. Set RENDER_URL (e.g. https://ajaira-api.onrender.com) in Netlify's environment.
const fs = require('fs'), path = require('path');
const api = (process.env.RENDER_URL || '').replace(/\/$/, '');
if (!/^https:\/\/[a-z0-9.-]+$/i.test(api)) { console.error('Set RENDER_URL to your Render service URL, e.g. https://ajaira-api.onrender.com'); process.exit(1); }
require('./vendor');
const web = path.join(__dirname, '../../frontend');
const app = ['home', 'explore', 'notifications', 'messages', 'bookmarks', 'settings', 'search', 'post', 'tag', 'u', 'login', 'register', 'forgot', 'reset', 'verify', 'onboarding'];
fs.writeFileSync(path.join(web, '_redirects'), [
  `/api/*  ${api}/api/:splat  200`,
  ...app.flatMap(r => [`/${r}  /app.html  200`, `/${r}/*  /app.html  200`])
].join('\n') + '\n');
const csp = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://res.cloudinary.com; media-src 'self' blob: https://res.cloudinary.com; connect-src 'self' ${api} ${api.replace('https', 'wss')}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`;
fs.writeFileSync(path.join(web, '_headers'), `/*\n  Content-Security-Policy: ${csp}\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  Strict-Transport-Security: max-age=31536000\n`);
const config = path.join(web, 'js/config.js');
fs.writeFileSync(config, fs.readFileSync(config, 'utf8').replace(/SOCKET_URL = '.*?';/, `SOCKET_URL = '${api}';`));
console.log('Netlify files written for', api);
