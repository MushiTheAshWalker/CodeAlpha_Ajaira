// Application shell and router.
import { html, el, set, icon, $, $$, on, debounce } from './utils/dom.js';
import { api, post } from './api.js';
import { state, listen, emit } from './state.js';
import { connect, disconnect, send } from './socket.js';
import { installPostEvents, syncCards } from './components/post.js';
import { composer } from './components/composer.js';
import { modal, menu, confirmBox, toast, fail, avatar, userRow, skeletons } from './components/ui.js';
import * as home from './pages/home.js';
import * as content from './pages/content.js';
import * as profile from './pages/profile.js';
import * as notifications from './pages/notifications.js';
import * as messages from './pages/messages.js';
import * as settings from './pages/settings.js';
import * as auth from './pages/auth.js';

const routes = [
  [/^\/home$/, home.render, { auth: true, title: 'Home', keep: true }],
  [/^\/explore$|^\/search$/, content.explore, { title: 'Explore' }],
  [/^\/tag\/([^/]+)$/, content.tag, { title: 'Hashtag' }],
  [/^\/post\/(\d+)$/, content.single, { title: 'Post' }],
  [/^\/u\/([^/]+)(?:\/(followers|following))?$/, profile.render, { title: 'Profile' }],
  [/^\/notifications$/, notifications.render, { auth: true, title: 'Notifications' }],
  [/^\/messages(?:\/(\d+))?$/, messages.render, { auth: true, title: 'Messages', wide: true }],
  [/^\/bookmarks$/, content.bookmarks, { auth: true, title: 'Bookmarks' }],
  [/^\/settings$/, settings.render, { auth: true, title: 'Settings' }],
  [/^\/onboarding$/, auth.onboarding, { auth: true, bare: true, title: 'Welcome' }],
  [/^\/login$/, auth.login, { bare: true, guest: true, title: 'Log in' }],
  [/^\/register$/, auth.register, { bare: true, guest: true, title: 'Join' }],
  [/^\/forgot$/, auth.forgot, { bare: true, title: 'Reset password' }],
  [/^\/reset$/, auth.reset, { bare: true, title: 'New password' }],
  [/^\/verify$/, auth.verify, { bare: true, title: 'Verify email' }]
];
const app = $('#app');
let cleanup = null, navigation = 0, kept = null, currentPath = null, feedStale = false;

const INFO = [['/about-ajaira', 'About'], ['/guidelines', 'Guidelines'], ['/privacy', 'Privacy'], ['/terms', 'Terms']];
const infoLinks = () => html`<nav class="side-info" aria-label="About AJAIRA">${INFO.map(([h, l]) => html`<a href="${h}">${l}</a>`)}<span>© ${new Date().getFullYear()} AJAIRA</span></nav>`;
const NAV = [['/home', 'house', 'Home'], ['/explore', 'compass', 'Explore'], ['/notifications', 'bell', 'Notifications', 'notifications'], ['/messages', 'mail', 'Messages', 'messages'], ['/bookmarks', 'bookmark', 'Bookmarks'], ['profile', 'user', 'Profile'], ['/settings', 'settings', 'Settings']];
const link = ([href, ic, label, count]) => {
  const to = href === 'profile' ? '/u/' + state.me.username : href;
  return html`<a class="nav-link" href="${to}" data-link aria-label="${label}">${icon(ic)}<span class="label-text">${label}</span>${count ? html`<span class="badge" data-count="${count}" hidden></span>` : ''}</a>`;
};
function shell() {
  if ($('.layout', app)) return $('#main');
  const me = state.me;
  set(app, html`<div class="layout">
    <header class="topbar"><a class="brand" href="${me ? '/home' : '/'}" ${me ? 'data-link' : ''}><img src="/assets/images/logo.png" alt="">AJAIRA</a><span>${me ? html`<a class="icon-btn" href="/bookmarks" data-link aria-label="Bookmarks">${icon('bookmark')}</a><button class="icon-btn" data-more-menu aria-label="Menu" aria-haspopup="menu">${icon('menu')}</button>` : html`<a class="btn btn-primary btn-sm" href="/register" data-link>Join</a>`}</span></header>
    <nav class="sidebar" aria-label="Main"><a class="brand" href="${me ? '/home' : '/'}" ${me ? 'data-link' : ''}><img src="/assets/images/logo.png" alt=""><span>AJAIRA</span></a>
      ${me ? html`${NAV.map(link)}${me.role ? html`<a class="nav-link admin-link" href="/admin" aria-label="Super admin panel">${icon('shield')}<span class="label-text">${me.role === 'super_admin' ? 'Super Admin' : 'Admin'}</span></a>` : ''}
        <button class="btn btn-primary post-btn" data-compose aria-label="Create post">${icon('plus')}<span>Create post</span></button>
        <div class="side-foot"><a class="me-chip" href="/u/${me.username}" data-link>${avatar(me)}<span class="who"><b>${me.name}</b><span>@${me.username}</span></span></a>
        <button class="nav-link logout" data-logout aria-label="Log out">${icon('log-out')}<span class="label-text">Log out</span></button>${infoLinks()}</div>`
    : html`${link(['/explore', 'compass', 'Explore'])}<a class="btn btn-primary" href="/register" data-link>Join AJAIRA</a><a class="btn btn-secondary" href="/login" data-link>Log in</a><div class="side-foot">${infoLinks()}</div>`}</nav>
    <main class="main" id="main" tabindex="-1"></main>
    <aside class="rightbar" aria-label="Discover"></aside>
    ${me ? html`<nav class="bottombar" aria-label="Main">${[NAV[0], NAV[1]].map(link)}<button class="btn btn-primary" data-compose aria-label="Create post">${icon('plus')}</button>${[NAV[2], NAV[3], NAV[5]].map(link)}</nav>` : ''}</div>`);
  rightbar();
  badges();
  return $('#main');
}
async function rightbar() {
  const box = $('.rightbar');
  set(box, html`<form role="search"><input class="input" type="search" name="q" placeholder="Search AJAIRA" aria-label="Search" maxlength="80"></form><div data-side>${skeletons(1)}</div>`);
  $('form', box).onsubmit = e => { e.preventDefault(); const q = e.target.q.value.trim(); if (q) { navigate('/explore?q=' + encodeURIComponent(q)); e.target.reset(); } };
  try {
    const [explore, suggested] = await Promise.all([api('/search/explore'), state.me ? api('/users/suggestions') : { users: [] }]);
    const popular = explore.posts.filter(p => p.body).slice(0, 3);
    set($('[data-side]', box), html`
      ${explore.tags.length ? html`<section class="card panel"><h3>Trending</h3>${explore.tags.slice(0, 5).map(t => html`<a class="tag-row" href="/tag/${t.tag}" data-link>#${t.tag}<span class="muted small">${t.uses}</span></a>`)}</section>` : ''}
      ${suggested.users.length ? html`<section class="card panel"><h3>Who to follow</h3>${suggested.users.slice(0, 4).map(u => userRow(u, profile.followButton(u), u.reason))}</section>` : ''}
      ${popular.length ? html`<section class="card panel"><h3>Popular right now</h3>${popular.map(p => html`<a href="/post/${p.id}" data-link style="display:block;padding:7px 0"><b class="small">${p.author.name}</b><br><span class="muted small">${p.body.slice(0, 90)}</span></a>`)}</section>` : ''}`);
  } catch { set($('[data-side]', box), ''); }
}
function badges() {
  for (const key of ['notifications', 'messages']) {
    const n = state.counts[key];
    $$(`[data-count="${key}"]`).forEach(b => {
      const text = n > 99 ? '99+' : String(n);
      if (n && b.textContent !== text) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
      b.textContent = text; b.hidden = !n;
    });
  }
  const total = state.counts.notifications + state.counts.messages;
  document.title = document.title.replace(/^\(\d+\+?\) /, '');
  if (total) document.title = `(${total > 99 ? '99+' : total}) ${document.title}`;
}
async function refreshMe() {
  const { user, counts, announcement, verificationRequired } = await api('/auth/me');
  state.me = user; state.announcement = announcement; state.verificationRequired = verificationRequired;
  if (counts) state.counts = counts;
  const chip = $('.me-chip');
  if (chip && user) set(chip, html`${avatar(user)}<span class="who"><b>${user.name}</b><span>@${user.username}</span></span>`);
  badges();
}

export function navigate(path, { replace = false, pop = false } = {}) {
  const url = new URL(path, location.origin);
  const match = routes.find(([re]) => re.test(url.pathname));
  if (!match) return location.assign(url.href);
  const [re, render, opts] = match;
  if (opts.auth && !state.me) return navigate('/login?next=' + encodeURIComponent(url.pathname), { replace: true });
  if (opts.guest && state.me) return navigate('/home', { replace: true });
  const n = ++navigation;
  // Remember the home feed (DOM and scroll) so coming back is instant and in place.
  const main = $('#main', app);
  if (kept && currentPath === '/home' && main && url.pathname !== '/home') { kept.scroll = scrollY; kept.nodes = [...main.childNodes]; }
  if (!pop) history[replace ? 'replaceState' : 'pushState']({}, '', url);
  if (!(currentPath === '/home' && kept)) cleanup?.();
  cleanup = null;
  $$('dialog[open]').forEach(d => d.remove()); document.body.classList.remove('locked'); $$('.menu').forEach(m => m.remove());
  currentPath = url.pathname;
  // Drop the kept home feed if its contents are out of date or it is being rebuilt.
  if (opts.keep && kept && (feedStale || !kept.nodes)) { kept.cleanup?.(); kept = null; }
  if (opts.keep) feedStale = false;
  document.title = `${opts.title} · AJAIRA`;
  let root;
  if (opts.bare) { kept?.cleanup?.(); kept = null; set(app, ''); root = el('<div></div>'); app.append(root); }
  else {
    const outlet = shell();
    $('.layout').classList.toggle('wide', !!opts.wide);
    root = el('<div class="enter"></div>');
    $$('.nav-link').forEach(a => a.getAttribute('href') === url.pathname || (a.getAttribute('href') === '/messages' && url.pathname.startsWith('/messages/')) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    if (opts.keep && kept?.nodes) {
      outlet.replaceChildren(...kept.nodes); kept.nodes = null;
      syncCards([outlet]);
      if (pop) scrollTo(0, kept.scroll); else scrollTo({ top: 0 });
      badges(); return;
    }
    outlet.replaceChildren();
    if (state.announcement) outlet.append(el(html`<div class="banner">${icon('megaphone')}${state.announcement}</div>`));
    if (state.me && !state.me.emailVerified) {
      const b = el(html`<div class="banner">${icon('mail-warning')}<span>Verify your email${state.verificationRequired ? ' to start posting' : ''}.</span><button class="btn btn-secondary btn-sm">Resend link</button></div>`);
      $('button', b).onclick = () => post('/auth/resend').then(() => toast('Verification email sent')).catch(fail);
      outlet.append(b);
    }
    outlet.append(root);
    scrollTo(0, 0);
    badges();
  }
  Promise.resolve(render(root, (url.pathname.match(re) || []).slice(1).map(v => v && decodeURIComponent(v)))).then(done => {
    if (opts.keep) kept = { cleanup: done };
    // If the user already moved on, clean this page up right away.
    if (n !== navigation) { if (!opts.keep) done?.(); } else cleanup = opts.keep ? null : done;
  }).catch(e => { console.error(e); toast('Something went wrong loading this page. Please try again.', 'error'); });
}

async function notificationMenu(anchor) {
  if ($('.note-pop')) return $('.note-pop').remove();
  const pop = el(html`<div class="menu note-pop" role="dialog" aria-label="Recent notifications">${skeletons(1)}</div>`);
  document.body.append(pop);
  const box = anchor.getBoundingClientRect();
  pop.style.top = box.top + 'px'; pop.style.left = box.right + 8 + 'px';
  const close = () => { pop.remove(); removeEventListener('pointerdown', outside, true); removeEventListener('keydown', escape); };
  const outside = e => !pop.contains(e.target) && !anchor.contains(e.target) && close();
  const escape = e => e.key === 'Escape' && (close(), anchor.focus());
  addEventListener('pointerdown', outside, true); addEventListener('keydown', escape);
  on(pop, 'click', 'a[data-link]', () => setTimeout(close));
  try {
    const { notifications: list } = await api('/notifications');
    set(pop, html`${list.slice(0, 6).map(n => html`<a class="note ${n.read ? '' : 'unread'}" href="${notifications.noteLink(n)}" data-link><span class="small">${notifications.noteText(n)}</span></a>`)}${list.length ? '' : html`<p class="muted small" style="padding:12px">All quiet for now.</p>`}<a class="btn btn-ghost btn-sm btn-block" href="/notifications" data-link>See all</a>`);
    $('a', pop)?.focus();
  } catch (e) { close(); fail(e); }
}
async function logout() {
  try { await post('/auth/logout'); } catch { /* cookie may already be gone */ }
  disconnect();
  location.assign('/');
}
function wire() {
  // Desktop: the bell opens a dropdown of recent activity. Phones go straight to the full page.
  document.body.addEventListener('click', e => {
    const a = e.target.closest('.sidebar a[href="/notifications"]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || location.pathname === '/notifications') return;
    e.preventDefault(); e.stopPropagation();
    notificationMenu(a);
  }, true);
  on(document.body, 'click', 'a[data-link]', (e, a) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    const href = a.getAttribute('href');
    if (href === location.pathname + location.search) return scrollTo({ top: 0, behavior: 'smooth' });
    navigate(href);
  });
  on(document.body, 'click', '[data-compose]', () => {
    const m = modal('Create post', '');
    m.el.classList.add('compose-modal');
    m.body.append(composer({ autofocus: true, onDone: m.close }));
  });
  on(document.body, 'click', '[data-logout]', async () => { if (await confirmBox('Log out?', 'You will need your password to come back in.', 'Log out')) logout(); });
  on(document.body, 'click', '[data-more-menu]', (e, b) => menu(b, [
    { label: 'Settings', icon: 'settings', run: () => navigate('/settings') },
    state.me.role && { label: 'Admin panel', icon: 'shield', run: () => location.assign('/admin') },
    ...INFO.map(([h, l]) => ({ label: l, icon: 'info', run: () => location.assign(h) })),
    { label: 'Log out', icon: 'log-out', danger: true, run: logout }
  ]));
  installPostEvents(app);
  profile.installFollow();
  history.scrollRestoration = 'manual';
  addEventListener('popstate', () => navigate(location.href, { pop: true }));
  addEventListener('navigate', e => navigate(e.detail, { replace: e.detail === location.pathname }));
  addEventListener('logout', logout);
  addEventListener('feed:stale', () => { feedStale = true; });
  addEventListener('session-expired', () => { if (state.me) { state.me = null; disconnect(); location.assign('/login?next=' + encodeURIComponent(location.pathname)); } });
  const net = () => { $('.net-banner')?.remove(); if (!navigator.onLine) document.body.append(el('<div class="net-banner" role="alert">You are offline. Changes will not be saved.</div>')); };
  addEventListener('online', net); addEventListener('offline', net); net();
  const refresh = debounce(() => refreshMe().catch(() => {}), 300);
  listen('me:refresh', refresh);
  listen('socket:connected', refresh);
  listen('notification', n => {
    state.counts.notifications++; badges();
    toast(notifications.noteText(n), 'info', { label: 'View', run: () => navigate(notifications.noteLink(n)) });
  });
  listen('message', m => {
    if (m.senderId === state.me?.id || location.pathname === `/messages/${m.conversationId}`) return;
    state.counts.messages++; badges();
    if (!location.pathname.startsWith('/messages')) {
      send('delivered', { conversationId: m.conversationId, messageId: m.id });
      if (!m.muted) toast(`New message from ${m.sender.name}`, 'info', { label: 'Open', run: () => navigate('/messages/' + m.conversationId) });
    }
  });
}
async function start() {
  try { await refreshMe(); }
  catch (e) {
    set(app, html`<div class="empty" style="padding-top:20vh"><h3>AJAIRA can’t be reached</h3><p>${e.message}</p><button class="btn btn-primary">Try again</button></div>`);
    $('button', app).onclick = start;
    return;
  }
  wire();
  if (state.me) connect();
  navigate(location.href, { replace: true });
}
start();
