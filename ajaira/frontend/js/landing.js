import { CONTACT_EMAIL, SOCIAL_LINKS } from './config.js';
const $ = (q, n = document) => n.querySelector(q), $$ = (q, n = document) => [...n.querySelectorAll(q)];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const nav = $('#lnav'), burger = $('.burger', nav);
const onScroll = () => nav.classList.toggle('solid', scrollY > 10);
addEventListener('scroll', onScroll, { passive: true });
onScroll();
const setMenu = open => { nav.classList.toggle('open', open); burger.setAttribute('aria-expanded', open); };
burger.onclick = () => setMenu(!nav.classList.contains('open'));
addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });

// Signed-in visitors get a way back to their feed instead of Login and Join.
fetch('/api/auth/me').then(r => r.json()).then(d => {
  if (!d.user) return;
  const a = document.createElement('a');
  a.className = 'btn btn-primary btn-sm'; a.href = '/home'; a.textContent = 'Open my feed';
  $('.nav-cta').replaceChildren(a);
}).catch(() => {});

// Home page: scale the preview so the whole page fits the screen without scrolling.
const stage = $('.stage');
if (stage) {
  const box = $('.showcase', stage);
  const fit = () => {
    const k = Math.min(1.08, stage.clientWidth / 540, stage.clientHeight / 540);
    box.style.setProperty('--k', Math.max(k, 0));
    stage.classList.toggle('tiny', k < .34);
  };
  new ResizeObserver(fit).observe(stage);
  fit();
  if (!calm && matchMedia('(pointer:fine)').matches) {
    addEventListener('pointermove', e => {
      box.style.setProperty('--rx', `${(e.clientY / innerHeight - .5) * -6}deg`);
      box.style.setProperty('--ry', `${(e.clientX / innerWidth - .5) * 8}deg`);
    }, { passive: true });
  }
}

function burst(emoji, from) {
  if (calm) return;
  const r = from.getBoundingClientRect();
  for (let i = 0; i < 9; i++) {
    const s = document.createElement('span');
    s.className = 'burst'; s.textContent = emoji; s.setAttribute('aria-hidden', 'true');
    s.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top}px;--x:${(Math.random() - .5) * 180}px;--y:${-60 - Math.random() * 150}px;animation-delay:${i * 30}ms`;
    s.onanimationend = () => s.remove();
    document.body.append(s);
  }
}
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.burst) burst(b.dataset.burst, b);
  if ('like' in b.dataset || 'save' in b.dataset || 'follow' in b.dataset) {
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', on);
    if ('like' in b.dataset) { b.textContent = on ? '❤️ Loved' : '🤍 Love'; if (on) burst('❤️', b); }
    if ('save' in b.dataset) b.textContent = on ? '✅ Saved' : '🔖 Save';
    if ('follow' in b.dataset) { b.textContent = on ? 'Following' : 'Follow'; if (on) burst('✨', b); }
  }
  if (b.dataset.swatch) $('[data-preview]').className = 'preview ' + b.dataset.swatch;
  if ('devToggle' in b.dataset) {
    const more = $('#devmore'); more.hidden = !more.hidden;
    b.setAttribute('aria-expanded', !more.hidden); b.textContent = more.hidden ? 'Developer details' : 'Hide details';
  }
});

// Features page playground. Everything stays in this browser tab.
$('[data-compose]')?.addEventListener('input', e => {
  const out = $('[data-preview]');
  out.replaceChildren(...(e.target.value || 'Your words appear here').split(/(#[\p{L}\p{N}_]+)/u).map((part, i) => {
    if (!(i % 2)) return part;
    const em = document.createElement('em'); em.textContent = part; return em;
  }));
});
const poll = $('[data-poll]');
if (poll) {
  const opts = $$('[data-opt]', poll);
  let chosen = null;
  opts.forEach(o => o.onclick = () => {
    chosen = o;
    opts.forEach(x => { const pct = x === chosen ? 100 : 0; $('i', x).style.width = pct + '%'; $('b', x).textContent = pct + '%'; x.setAttribute('aria-pressed', x === chosen); });
  });
}
$('[data-chat]')?.addEventListener('submit', e => {
  e.preventDefault();
  const input = $('input', e.target), log = $('[data-log]'), text = input.value.trim();
  if (!text) return;
  const bubble = (t, me) => { const d = document.createElement('div'); d.className = 'm' + (me ? ' me' : ''); d.textContent = t; log.append(d); log.scrollTop = log.scrollHeight; };
  bubble(text, true); input.value = '';
  setTimeout(() => bubble('Nice! Join AJAIRA to chat with real people ✨'), 700);
});

// Discover page: real public posts only, with an honest empty state.
const posts = $('[data-posts]');
if (posts) {
  const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  fetch('/api/search/explore').then(r => r.ok ? r.json() : Promise.reject()).then(d => {
    const tags = $('[data-tags]');
    tags.replaceChildren(...d.tags.map(t => { const a = make('a', 'topic', '#' + t.tag); a.href = '/tag/' + encodeURIComponent(t.tag); return a; }));
    if (!d.tags.length) tags.append(make('span', 'muted', 'No topics yet. Start one with a #tag.'));
    posts.replaceChildren(...d.posts.slice(0, 6).map(p => {
      const card = make('a', 'card pcard'); card.href = '/post/' + p.id;
      const who = make('b', '', p.author.name || p.author.username), handle = make('small', 'muted', '@' + p.author.username);
      card.append(who, handle, make('p', '', p.body || '📷 Shared a moment'));
      const img = p.media?.find(m => m.type === 'image');
      if (img) { const i = make('img'); i.src = img.url; i.alt = img.alt || ''; i.loading = 'lazy'; card.append(i); }
      return card;
    }));
    if (!d.posts.length) posts.append(make('p', 'muted', 'No public posts yet. Yours could be the first.'));
  }).catch(() => { posts.replaceChildren(make('p', 'muted', 'Posts could not be loaded. Please refresh the page.')); $('[data-tags]').replaceChildren(); });
}

// About page: developer details come from js/developer.js.
if ($('[data-dev]')) import('./developer.js').then(({ DEVELOPER: me }) => {
  for (const n of $$('[data-dev]')) {
    const key = n.dataset.dev;
    if (key === 'skills') n.replaceChildren(...(me.skills || []).map(s => Object.assign(document.createElement('li'), { textContent: s })));
    else if (key === 'links') n.replaceChildren(...(me.links || []).filter(l => /^(https?:|mailto:)/i.test(l.url)).map(l => Object.assign(document.createElement('a'), { textContent: l.label, href: l.url, rel: 'noopener', target: '_blank' })));
    else n.textContent = me[key] || '';
  }
});

if (matchMedia('(prefers-reduced-motion: no-preference)').matches && 'IntersectionObserver' in window) {
  document.documentElement.classList.add('js');
  const seen = new IntersectionObserver(entries => entries.forEach(e => e.isIntersecting && (e.target.classList.add('in'), seen.unobserve(e.target))), { threshold: .12 });
  document.querySelectorAll('.reveal').forEach(n => seen.observe(n));
}
document.querySelector('[data-year]').textContent = new Date().getFullYear();
const rules = document.querySelector('[data-guidelines]');
if (rules) fetch('/api/guidelines').then(r => r.json()).then(d => rules.textContent = d.text).catch(() => rules.textContent = 'The guidelines could not be loaded. Please try again.');
const contact = document.querySelector('[data-contact]');
if (contact && CONTACT_EMAIL) { const a = document.createElement('a'); a.href = 'mailto:' + CONTACT_EMAIL; a.textContent = CONTACT_EMAIL; contact.replaceChildren('Email us: ', a); }
for (const s of SOCIAL_LINKS) { const li = document.createElement('li'), a = document.createElement('a'); a.href = s.url; a.textContent = s.label; a.rel = 'noopener'; li.append(a); document.querySelector('[data-social]')?.append(li); }
