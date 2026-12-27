const env = require('../config/env');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function send(to, subject, text, link) {
  if (!env.brevoKey) { if (!env.prod) console.log(`\n[mail → ${to}] ${subject}\n${text}\n${link || ''}\n`); return; }
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST', headers: { 'api-key': env.brevoKey, 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000),
    body: JSON.stringify({ sender: { name: 'AJAIRA', email: env.mailFrom }, to: [{ email: to }], subject,
      htmlContent: `<div style="font-family:sans-serif;color:#172033"><h2 style="color:#635BFF">AJAIRA</h2><p>${esc(text)}</p>${link ? `<p><a href="${esc(link)}">${esc(link)}</a></p>` : ''}</div>` })
  });
  if (!res.ok) throw new Error('Brevo responded ' + res.status);
}
// Mail failures are logged and never break the request that triggered them.
module.exports = (to, subject, text, link) => send(to, subject, text, link).catch(e => console.error('email failed:', e.message));
