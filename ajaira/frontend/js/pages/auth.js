import { html, set, icon, $, $$, on, debounce } from '../utils/dom.js';
import { api, post, patch, upload } from '../api.js';
import { state } from '../state.js';
import { toast, fail, busy, avatar, userRow, empty, photoPicker, watchPhoto } from '../components/ui.js';
import { followButton } from './profile.js';

const THEME = html`<button type="button" class="icon-btn theme-btn auth-theme" data-theme-toggle aria-label="Switch between dark and light mode" title="Dark / light mode"><span class="t-moon" aria-hidden="true">🌙</span><span class="t-sun" aria-hidden="true">☀️</span></button>`;
const shell = (root, inner, art = 'login') => {
  const join = art === 'signup';
  set(root, html`<div class="auth"><aside class="auth-art"><a class="brand" href="/"><img src="/assets/images/logo.png" alt="">AJAIRA</a>
    <div class="art-stage"><img class="art-img" src="/assets/images/${art}.png" alt="">
      <span class="chip-float c1" aria-hidden="true">${join ? '🎉 Say hello' : '❤️ Welcome back'}</span><span class="chip-float c2" aria-hidden="true">${join ? '📸 Share moments' : '💬 New chats'}</span><span class="chip-float c3" aria-hidden="true">${join ? '🤝 Find your people' : '🔥 See what’s trending'}</span></div>
    <div><h2>${join ? 'Join the conversation.' : 'Your people are here.'}</h2><p>Connect. Express. Discover. Enjoy.</p></div></aside>
    <main class="auth-form" id="main"><a class="auth-back" href="/">← Home</a>${THEME}<a class="brand auth-mobile-brand" href="/"><img src="/assets/images/logo.png" alt="">AJAIRA</a><div class="auth-box card enter">${inner}</div></main></div>`);
  // Show / hide button on every password box.
  $$('input[type=password]', root).forEach(input => {
    const wrap = document.createElement('div'); wrap.className = 'pw';
    const eye = document.createElement('button'); eye.type = 'button'; eye.className = 'pw-eye'; eye.textContent = 'Show';
    input.replaceWith(wrap); wrap.append(input, eye);
    eye.onclick = () => { const hidden = input.type === 'password'; input.type = hidden ? 'text' : 'password'; eye.textContent = hidden ? 'Hide' : 'Show'; };
  });
};
const field = (name, label, type, extra = '') => html`<div class="field"><label for="f-${name}">${label}</label><input class="input" id="f-${name}" name="${name}" type="${type}" ${extra === 'new' ? html`autocomplete="new-password"` : extra ? html`autocomplete="${extra}"` : ''} required><span class="field-error" data-err="${name}" aria-live="polite"></span></div>`;
function submit(form, work) {
  form.onsubmit = e => {
    e.preventDefault();
    $$('[data-err]', form).forEach(x => x.textContent = '');
    busy($('button.btn-primary', form), async () => {
      try { await work(Object.fromEntries(new FormData(form))); }
      catch (err) {
        let shown = false;
        for (const [k, msg] of Object.entries(err.data?.fields || {})) { const s = $(`[data-err="${k}"]`, form); if (s) { s.textContent = msg; shown = true; } }
        if (!shown) toast(err.message, 'error');
      }
    });
  };
}
const go = path => location.assign(path);

export function login(root) {
  shell(root, html`<form novalidate><h1>Welcome back</h1><p class="muted" style="margin-bottom:20px">New here? <a href="/register" data-link><b>Join AJAIRA</b></a></p>
    ${field('identifier', 'Username or email', 'text', 'username')}${field('password', 'Password', 'password', 'current-password')}
    <p style="display:flex;justify-content:space-between;margin-bottom:16px"><label class="check"><input type="checkbox" name="remember" checked>Remember me</label><a href="/forgot" data-link class="small"><b>Forgot password?</b></a></p>
    <button class="btn btn-primary btn-block">Log in</button></form>`);
  submit($('form', root), async d => {
    await post('/auth/login', { ...d, remember: !!d.remember });
    const next = new URLSearchParams(location.search).get('next');
    if (next?.startsWith('/') && !next.startsWith('//')) return go(next);
    // One log in page for everyone: the account's role decides where it opens.
    const { user } = await api('/auth/me');
    go(user?.role ? '/admin' : '/home');
  });
}
export function register(root) {
  shell(root, html`<form novalidate><h1>Create your account</h1><p class="muted" style="margin-bottom:20px">Already a member? <a href="/login" data-link><b>Log in</b></a></p>
    <div class="two">${field('name', 'Full name', 'text', 'name')}${field('username', 'Username', 'text', 'username')}</div>${field('email', 'Email', 'email', 'email')}${field('password', 'Password', 'password', 'new')}
    <div class="strength" style="margin:-10px 0 4px"><i></i></div><p class="small muted" data-strength style="margin-bottom:12px">8+ characters with a letter and a number.</p>
    <ul class="pw-rules" aria-label="Password rules"><li data-rule="len">8 or more characters</li><li data-rule="letter">A letter</li><li data-rule="num">A number</li></ul>
    ${field('confirm', 'Confirm password', 'password', 'new')}
    <label class="check" style="margin-bottom:6px"><input type="checkbox" name="terms" value="true"><span>I am 13 or older and accept the <a href="/terms" target="_blank"><b>Terms</b></a> and <a href="/privacy" target="_blank"><b>Privacy Policy</b></a>.</span></label><p class="field-error" data-err="terms" style="margin-bottom:10px"></p>
    <button class="btn btn-primary btn-block">Join AJAIRA</button></form>`, 'signup');
  const f = $('form', root);
  f.password.addEventListener('input', () => {
    const v = f.password.value;
    const score = [v.length >= 8, v.length >= 12, /\d/.test(v) && /\p{L}/u.test(v), /[^\p{L}\d]/u.test(v)].filter(Boolean).length;
    const bar = $('.strength i', f); bar.style.transform = `scaleX(${score / 4})`; bar.style.background = ['var(--danger)', 'var(--danger)', 'var(--warning)', 'var(--accent)', 'var(--accent)'][score];
    for (const [rule, ok] of [['len', v.length >= 8], ['letter', /\p{L}/u.test(v)], ['num', /\d/.test(v)]]) $(`[data-rule="${rule}"]`, f).classList.toggle('ok', ok);
    $('[data-strength]', f).textContent = v ? ['Too short', 'Weak', 'Fair', 'Good', 'Strong'][score] : '8+ characters with a letter and a number.';
  });
  const check = debounce(async (key, value) => {
    const out = $(`[data-err="${key}"]`, f);
    if (value.length < 3) return;
    const r = await api(`/auth/available?${key}=${encodeURIComponent(value)}`).catch(() => null);
    if (r && f[key].value === value) out.textContent = r.available ? '' : key === 'email' ? 'That email is already registered.' : 'That username is taken.';
  }, 400);
  f.username.addEventListener('input', () => check('username', f.username.value));
  f.email.addEventListener('change', () => check('email', f.email.value));
  submit(f, async d => { await post('/auth/register', { ...d, terms: d.terms || 'false' }); go('/onboarding'); });
}
export function forgot(root) {
  shell(root, html`<form novalidate><h1>Reset your password</h1><p class="muted" style="margin-bottom:20px">We’ll email you a link. <a href="/login" data-link><b>Back to log in</b></a></p>${field('email', 'Email', 'email', 'email')}<button class="btn btn-primary btn-block">Send reset link</button></form>`);
  submit($('form', root), async d => { await post('/auth/forgot', d); shell(root, html`<h1>Check your email</h1><p class="muted">If an account exists for that address, a reset link is on its way. It works for 30 minutes.</p>`); });
}
export function reset(root) {
  const token = new URLSearchParams(location.search).get('token') || '';
  shell(root, html`<form novalidate><h1>Choose a new password</h1>${field('password', 'New password', 'password', 'new')}<button class="btn btn-primary btn-block">Save password</button></form>`);
  submit($('form', root), async d => { await post('/auth/reset', { token, password: d.password }); toast('Password updated. Please log in.'); setTimeout(() => go('/login'), 900); });
}
export async function verify(root) {
  shell(root, html`<h1>Verifying…</h1>`);
  try { await post('/auth/verify', { token: new URLSearchParams(location.search).get('token') || '' }); shell(root, html`<h1>Email verified 🎉</h1><p><a class="btn btn-primary" href="/home">Continue to AJAIRA</a></p>`); }
  catch (e) { shell(root, html`<h1>Link not valid</h1><p class="muted">${e.message}</p><p><a class="btn btn-secondary" href="/home">Go to AJAIRA</a></p>`); }
}
const INTERESTS = ['photography', 'travel', 'food', 'technology', 'music', 'cricket', 'football', 'art', 'books', 'movies', 'gaming', 'fashion', 'science', 'nature', 'fitness', 'business'];
export function onboarding(root) {
  let step = 0;
  const picked = new Set(state.me.interests);
  const finish = async () => { try { await patch('/profiles/me', { onboarded: true }); go('/home'); } catch (e) { fail(e); } };
  const frame = (title, text, body, next) => {
    set(root, html`<div class="card onboard enter"><div class="steps">${[0, 1, 2, 3].map(i => html`<i class="${i <= step ? 'done' : ''}"></i>`)}</div><h1>${title}</h1><p class="muted" style="margin:6px 0 18px">${text}</p>${body}
      <p style="display:flex;justify-content:space-between;margin-top:22px"><button class="btn btn-ghost" data-skip>Skip</button><button class="btn btn-primary" data-next>${step === 3 ? 'Enter AJAIRA' : 'Continue'}</button></p></div>`);
    $('[data-skip]', root).onclick = () => { step++; step > 3 ? finish() : show(); };
    $('[data-next]', root).onclick = e => busy(e.currentTarget, async () => { try { await next(); step++; step > 3 ? await finish() : show(); } catch (err) { fail(err); } });
  };
  async function show() {
    if (step === 0) frame('Add a profile photo', 'Help people recognise you.', photoPicker(state.me, 'ob-photo'), async () => {
      const file = $('input[type=file]', root).files[0];
      if (file) { const d = new FormData(); d.append('file', file); await upload('/profiles/me/avatar', d).promise; }
    });
    if (step === 0) watchPhoto($('input[type=file]', root));
    if (step === 1) frame('Say something about you', 'A short bio shows on your profile.', html`<textarea class="input" maxlength="280" aria-label="Bio">${state.me.bio}</textarea>`, () => patch('/profiles/me', { bio: $('textarea', root).value }));
    if (step === 2) {
      frame('What are you into?', 'This shapes your Discover feed. Change it any time.', html`<div class="chips">${INTERESTS.map(i => html`<button type="button" class="chip" aria-pressed="${picked.has(i)}" data-i="${i}">${i}</button>`)}</div>`, () => patch('/profiles/me', { interests: [...picked] }));
      $$('[data-i]', root).forEach(b => b.onclick = () => { picked.has(b.dataset.i) ? picked.delete(b.dataset.i) : picked.add(b.dataset.i); b.setAttribute('aria-pressed', picked.has(b.dataset.i)); });
    }
    if (step === 3) {
      const { users } = await api('/users/suggestions').catch(() => ({ users: [] }));
      frame('Follow a few people', 'Their posts fill your Following feed.', users.length ? html`${users.map(u => userRow(u, followButton(u), u.reason))}` : empty('users', 'You are early', 'There is nobody to suggest yet. Invite a friend.'), async () => {});
    }
  }
  show();
}
