// `html` escapes every interpolation by default; only other `html` results are inserted as markup.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const out = v => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(out).join('') : v === false || v == null ? '' : esc(v);
export const html = (s, ...v) => new Safe(s.reduce((a, part, i) => a + part + (i < v.length ? out(v[i]) : ''), ''));
export const raw = s => new Safe(s);
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const el = markup => { const t = document.createElement('template'); t.innerHTML = String(markup).trim(); return t.content.firstElementChild; };
export const set = (node, markup) => { node.innerHTML = String(markup); return node; };
// Event delegation: on(root, 'click', '[data-act]', (event, matchedElement) => {})
export const on = (root, type, sel, fn) => root.addEventListener(type, e => { const t = e.target.closest(sel); if (t && root.contains(t)) fn(e, t); });
export const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
// crypto.randomUUID exists only on https and localhost, so build a v4 id when it is missing.
export const uid = () => crypto.randomUUID?.() ?? '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
export const copy = text => navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject(new Error('Clipboard unavailable'));

export function icon(name, cls = '') {
  const key = name.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join('');
  const node = window.lucide.icons[key] || window.lucide.icons.Circle;
  const body = node.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('');
  return raw(`<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`);
}
export function ago(date) {
  const s = (Date.now() - new Date(date)) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  if (s < 604800) return Math.floor(s / 86400) + 'd';
  return new Date(date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(s > 3e7 && { year: 'numeric' }) });
}
export const clock = date => new Date(date).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : word.endsWith('y') ? '' : 's'}`;
// Escape first, then turn URLs, #tags and @mentions into links.
export const linkify = text => raw(esc(text).replace(/(https?:\/\/[^\s<]+)|(^|\s)#([\p{L}\p{M}\p{N}_]{1,50})|(^|\s)@([a-z0-9_.]{2,23}[a-z0-9_])/giu,
  (m, url, s1, tag, s2, user) => url ? `<a href="${url}" target="_blank" rel="noopener noreferrer nofollow">${url}</a>`
    : tag ? `${s1}<a href="/tag/${encodeURIComponent(tag.toLowerCase())}" data-link>#${tag}</a>` : `${s2}<a href="/u/${user.toLowerCase()}" data-link>@${user}</a>`));
// Ask Cloudinary for an appropriately sized, modern-format image.
export const sized = (url, w) => url?.includes('res.cloudinary.com') ? url.replace('/upload/', `/upload/f_auto,q_auto,c_limit,w_${w}/`) : url;
