import { html, el, set, icon, $, $$, on, sized } from '../utils/dom.js';

export function toast(message, type = 'success', action) {
  const host = $$('dialog[open]').pop() || document.body;
  const box = $('.toasts') || el('<div class="toasts" role="status" aria-live="polite"></div>');
  if (box.parentNode !== host) host.append(box);
  const icons = { success: 'circle-check', error: 'circle-alert', warning: 'triangle-alert', info: 'info' };
  const node = el(html`<div class="toast ${type}">${icon(icons[type])}<span>${message}</span>${action && html`<button type="button">${action.label}</button>`}</div>`);
  const close = () => { node.classList.add('out'); setTimeout(() => node.remove(), 220); };
  if (action) node.querySelector('button').onclick = () => { close(); action.run(); };
  box.append(node);
  setTimeout(close, action ? 8000 : 4200);
  while (box.children.length > 3) box.firstChild.remove();
}
export const fail = (e, retry) => e?.status !== 401 && toast(e.message, 'error', retry && { label: 'Retry', run: retry });
// Disable a button and show a spinner while work runs; also blocks double submits.
export async function busy(button, work) {
  if (button.disabled) return;
  button.disabled = true; button.classList.add('loading');
  try { return await work(); } finally { button.disabled = false; button.classList.remove('loading'); }
}
// Native <dialog> gives focus trapping, Escape and top-layer for free.
export function modal(title, body, { onClose } = {}) {
  const d = el(html`<dialog class="modal" aria-label="${title}"><div class="modal-head"><h3>${title}</h3><button class="icon-btn" data-close aria-label="Close">${icon('x')}</button></div><div class="modal-body">${body}</div></dialog>`);
  const opener = document.activeElement;
  let closing = false;
  const close = () => {
    if (closing) return; closing = true;
    d.classList.remove('open');
    setTimeout(() => { const toasts = $('.toasts', d); if (toasts) document.body.append(toasts); d.close(); d.remove(); if (!$('dialog[open]')) document.body.classList.remove('locked'); opener?.focus?.(); onClose?.(); }, 200);
  };
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-close]')) close(); });
  document.body.append(d); document.body.classList.add('locked'); d.showModal();
  requestAnimationFrame(() => d.classList.add('open'));
  return { el: d, body: $('.modal-body', d), close };
}
export function confirmBox(title, message, label = 'Confirm', danger = false) {
  return new Promise(resolve => {
    let answer = false;
    const m = modal(title, html`<p class="muted">${message}</p><div style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px"><button class="btn btn-secondary" data-close>Cancel</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-yes>${label}</button></div>`, { onClose: () => resolve(answer) });
    $('[data-yes]', m.el).onclick = () => { answer = true; m.close(); };
  });
}
export function promptBox(title, { label, value = '', max = 500, multiline = false, submit = 'Save', required = true }) {
  return new Promise(resolve => {
    let answer = null;
    const m = modal(title, html`<form><div class="field"><label for="pb">${label}</label>${multiline ? html`<textarea class="input" id="pb" maxlength="${max}">${value}</textarea>` : html`<input class="input" id="pb" maxlength="${max}" value="${value}">`}</div><button class="btn btn-primary btn-block">${submit}</button></form>`, { onClose: () => resolve(answer) });
    $('form', m.el).onsubmit = e => { e.preventDefault(); const v = $('#pb', m.el).value.trim(); if (v || !required) { answer = v; m.close(); } };
    $('#pb', m.el).focus();
  });
}
// Popover menu with keyboard support. items: [{ label, icon, run, danger }]
let openMenu = null;
export function menu(anchor, items) {
  openMenu?.();
  const node = el(html`<div class="menu" role="menu">${items.filter(Boolean).map((it, i) => html`<button role="menuitem" data-i="${i}" class="${it.danger ? 'danger' : ''}">${it.icon && icon(it.icon)}${it.label}</button>`)}</div>`);
  const list = items.filter(Boolean);
  (anchor.closest('dialog') || document.body).append(node);
  const r = anchor.getBoundingClientRect(), h = node.offsetHeight, w = node.offsetWidth;
  node.style.top = Math.max(8, r.bottom + h + 8 > innerHeight ? r.top - h - 6 : r.bottom + 6) + 'px';
  node.style.left = Math.min(innerWidth - w - 8, Math.max(8, r.right - w)) + 'px';
  const close = () => { node.remove(); removeEventListener('pointerdown', outside, true); removeEventListener('keydown', keys, true); removeEventListener('scroll', close, true); openMenu = null; };
  const outside = e => !node.contains(e.target) && close();
  const keys = e => {
    const b = $$('button', node), i = b.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); anchor.focus(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length].focus(); }
    if (e.key === 'Tab') close();
  };
  on(node, 'click', '[data-i]', (e, t) => { close(); list[t.dataset.i].run(); });
  addEventListener('pointerdown', outside, true); addEventListener('keydown', keys, true); addEventListener('scroll', close, true);
  openMenu = close;
  $('button', node)?.focus({ preventScroll: true });
}
export const avatar = (user, cls = '') => user?.avatar
  ? html`<img class="avatar ${cls}" src="${sized(user.avatar, cls === 'lg' ? 240 : 96)}" alt="" loading="lazy">`
  : html`<span class="avatar ${cls}" aria-hidden="true">${(user?.name || '?').trim().charAt(0).toUpperCase()}</span>`;
export const badge = user => user?.verified ? html`<span title="Verified">${icon('badge-check', 'verified')}</span>` : '';
export const who = (user, sub) => html`<a class="who" href="/u/${user.username}" data-link><b>${user.name}${badge(user)}</b><span>${sub ?? '@' + user.username}</span></a>`;
export const userRow = (user, extra, sub) => html`<div class="user-row"><a href="/u/${user.username}" data-link tabindex="-1">${avatar(user)}</a>${who(user, sub)}${extra || ''}</div>`;
export const empty = (ic, title, text, action) => html`<div class="card empty enter">${icon(ic)}<h3>${title}</h3><p>${text}</p>${action || ''}</div>`;
export const skeletons = (n = 3) => html`${Array.from({ length: n }, () => html`<div class="card sk-post" aria-hidden="true"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>`)}`;
export function errorState(node, error, retry) {
  set(node, empty('wifi-off', 'Could not load this', error.message, html`<button class="btn btn-primary" data-retry>Try again</button>`));
  $('[data-retry]', node).onclick = retry;
}
export function lightbox(items, start = 0) {
  let i = start;
  const d = el(html`<dialog class="viewer" aria-label="Media viewer"><button class="icon-btn close" aria-label="Close">${icon('x')}</button><button class="icon-btn prev" aria-label="Previous">${icon('chevron-left')}</button><figure></figure><button class="icon-btn next" aria-label="Next">${icon('chevron-right')}</button></dialog>`);
  const show = n => {
    i = (n + items.length) % items.length; const m = items[i];
    set($('figure', d), m.type === 'video' ? html`<video src="${m.url}" controls autoplay playsinline></video>` : html`<img src="${sized(m.url, 2000)}" alt="${m.alt || ''}">`);
  };
  if (items.length < 2) $$('.prev,.next', d).forEach(b => b.hidden = true);
  $('.prev', d).onclick = () => show(i - 1); $('.next', d).onclick = () => show(i + 1);
  d.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') show(i - 1); if (e.key === 'ArrowRight') show(i + 1); });
  d.addEventListener('click', e => { if (e.target === d || e.target.closest('.close')) d.close(); });
  d.addEventListener('close', () => { const toasts = $('.toasts', d); if (toasts) document.body.append(toasts); d.remove(); document.body.classList.remove('locked'); });
  document.body.append(d); document.body.classList.add('locked'); d.showModal(); show(i);
}
export const EMOJI = ['😀', '😂', '🥹', '😍', '😎', '🤔', '😭', '😡', '👍', '👏', '🙏', '💪', '❤️', '🔥', '✨', '🎉', '🌿', '☕', '📸', '🎵', '⚽', '🌧️', '🌙', '🇧🇩'];
export function emojiMenu(anchor, input) {
  menu(anchor, []);
  const box = $('.menu'); box.classList.add('emoji-grid');
  set(box, html`${EMOJI.map(e => html`<button type="button">${e}</button>`)}`);
  on(box, 'click', 'button', (ev, b) => {
    input.setRangeText(b.textContent, input.selectionStart, input.selectionEnd, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
// Calls load() whenever the sentinel nears the viewport; returns a disconnect function.
export function infinite(sentinel, load) {
  const io = new IntersectionObserver(entries => entries[0].isIntersecting && load(), { rootMargin: '600px' });
  io.observe(sentinel);
  return () => io.disconnect();
}

// Round, centred profile photo chooser with a live preview.
export const photoPicker = (user, id) => html`<label class="photo-pick" for="${id}"><span class="photo-circle" data-circle>${user?.avatar ? html`<img src="${sized(user.avatar, 240)}" alt="">` : icon('camera')}</span><b>Add profile photo</b><span class="muted small">JPG, PNG or WebP, up to 8 MB</span><input class="sr-only" id="${id}" type="file" accept="image/*"></label>`;
export function watchPhoto(input) {
  let url;
  input.addEventListener('change', () => {
    const file = input.files[0];
    if (!file) return;
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(file);
    set($('[data-circle]', input.closest('label')), html`<img src="${url}" alt="Your new photo">`);
  });
}
