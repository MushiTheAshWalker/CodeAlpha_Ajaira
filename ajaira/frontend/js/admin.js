// Administration console. The server enforces every permission; this only hides what you cannot use.
import { html, set, icon, $, on, ago } from './utils/dom.js';
import { api, post, put } from './api.js';
import { toast, fail, promptBox, confirmBox, empty } from './components/ui.js';

const root = document.getElementById('admin');
const TABS = [['dashboard', 'Dashboard', 'dashboard', 'layout-dashboard'], ['users', 'Users', 'users.view', 'users'], ['posts', 'Posts', 'content', 'file-text'], ['reports', 'Reports', 'reports', 'flag'], ['audit', 'Audit log', 'audit', 'scroll-text'], ['settings', 'Platform', 'settings', 'settings'], ['admins', 'Admins', 'admins', 'user-cog']];
const ICONS = { accounts: 'users', newThisWeek: 'user-plus', signedInThisWeek: 'log-in', posts: 'file-text', reactions: 'heart', comments: 'message-circle', openReports: 'flag', sanctioned: 'ban' };
let perms = [], tab = 'dashboard', chart = null, view;
const can = p => perms.includes(p);
const reason = title => promptBox(title, { label: 'Reason (recorded in the audit log)', max: 500, multiline: true, submit: 'Confirm' });

const views = {
  async dashboard() {
    const { totals, growth } = await api('/admin/dashboard');
    const labels = { accounts: 'Accounts', newThisWeek: 'New this week', signedInThisWeek: 'Signed in this week', posts: 'Posts', reactions: 'Reactions', comments: 'Comments', openReports: 'Open reports', sanctioned: 'Suspended or banned' };
    set(view, html`<div class="stat-grid">${Object.entries(labels).map(([k, l]) => html`<div class="card stat"><span class="stat-icon">${icon(ICONS[k])}</span><span class="muted small">${l}</span><b>${totals[k]}</b></div>`)}</div><div class="card panel"><h2>New accounts · last 30 days</h2><div class="chart-box"><canvas></canvas></div></div>`);
    chart?.destroy();
    chart = new window.Chart($('canvas', view), { type: 'bar', data: { labels: growth.map(g => g.d.slice(5)), datasets: [{ label: 'Accounts', data: growth.map(g => g.n), backgroundColor: '#635BFF', borderRadius: 6, maxBarThickness: 36 }] }, options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } } });
  },
  async users(q = '') {
    const { users } = await api('/admin/users?q=' + encodeURIComponent(q));
    set(view, html`<form class="field" data-search><input class="input" name="q" placeholder="Search by name, username or email" value="${q}" aria-label="Search users"></form><div class="card scroll"><table><tr><th>Account</th><th>Status</th><th>Activity</th><th>Actions</th></tr>${users.map(u => html`<tr><td><a href="/u/${u.username}"><b>@${u.username}</b></a>${u.verified ? ' ✔' : ''}<br><span class="muted">${u.name} · ${u.email}${u.role ? ' · ' + u.role : ''}</span></td><td><span class="pill ${u.status === 'active' ? 'ok' : 'bad'}">${u.status}</span></td><td>${u.posts} posts · ${u.reports} reports<br><span class="muted">joined ${ago(u.createdAt)}</span></td><td class="actions-cell">
      ${can('users.verify') ? html`<button class="btn btn-secondary btn-sm" data-verify="${u.id}" data-v="${u.verified ? '' : '1'}">${u.verified ? 'Unverify' : 'Verify'}</button>` : ''}
      ${can('users.sanction') && !u.role ? (['suspended', 'banned'].includes(u.status) ? html`<button class="btn btn-secondary btn-sm" data-sanction="restore" data-id="${u.id}">Restore</button>` : html`<button class="btn btn-secondary btn-sm" data-sanction="suspend" data-id="${u.id}">Suspend 7 days</button><button class="btn btn-danger btn-sm" data-sanction="ban" data-id="${u.id}">Ban</button>`) : ''}
      ${can('users.delete') && !u.role ? html`<button class="btn btn-danger btn-sm" data-delete-user="${u.id}" data-name="${u.username}">Delete</button>` : ''}</td></tr>`)}</table></div>`);
    $('[data-search]', view).onsubmit = e => { e.preventDefault(); views.users(e.target.q.value).catch(fail); };
  },
  async posts(q = '') {
    const { posts } = await api('/admin/posts?q=' + encodeURIComponent(q));
    set(view, html`<form class="field" data-search><input class="input" name="q" placeholder="Search post text or username" value="${q}" aria-label="Search posts"></form><div class="card scroll"><table><tr><th>Post</th><th>Audience</th><th>Status</th><th>Action</th></tr>${posts.map(p => html`<tr><td class="post-cell"><b>@${p.username}</b> <span class="muted small">${ago(p.createdAt)}</span><br>${p.body.slice(0, 160) || '(media or repost)'}${p.files ? html`<br><span class="muted small">${p.files} attached file(s)</span>` : ''}</td><td>${p.visibility}</td><td><span class="pill ${p.removedAt ? 'bad' : 'ok'}">${p.removedAt ? 'removed' : 'live'}</span>${p.reports ? html`<br><span class="muted small">${p.reports} report(s)</span>` : ''}</td><td><button class="btn btn-sm ${p.removedAt ? 'btn-secondary' : 'btn-danger'}" data-post="${p.removedAt ? 'restore' : 'remove'}" data-id="${p.id}">${p.removedAt ? 'Restore' : 'Remove'}</button></td></tr>`)}</table></div>`);
    $('[data-search]', view).onsubmit = e => { e.preventDefault(); views.posts(e.target.q.value).catch(fail); };
  },
  async reports() {
    const { reports } = await api('/admin/reports');
    set(view, reports.length ? html`${reports.map(r => html`<div class="card panel"><h3>#${r.id} · ${r.type} · ${r.reason.replace('_', ' ')}</h3><p class="muted small">by @${r.reporter || 'deleted account'} · ${ago(r.createdAt)}</p>${r.details && html`<p>${r.details}</p>`}
      <pre>${r.snapshot.body ?? r.snapshot.username ?? ''}${r.snapshot.display_name ? `\n${r.snapshot.display_name}\n${r.snapshot.bio}` : ''}</pre>${[...(r.snapshot.media || []), ...(r.snapshot.attachments || [])].map(m => html`<p><a href="${m.url}" target="_blank" rel="noopener">View attached file</a></p>`)}
      <div class="actions-cell">${r.type !== 'user' ? html`<button class="btn btn-danger btn-sm" data-resolve="remove" data-id="${r.id}">Remove content</button>` : ''}<button class="btn btn-primary btn-sm" data-resolve="resolve" data-id="${r.id}">Mark resolved</button><button class="btn btn-secondary btn-sm" data-resolve="dismiss" data-id="${r.id}">Dismiss</button></div></div>`)}` : empty('shield-check', 'No open reports', 'Nothing needs review.'));
  },
  async audit() {
    const { logs } = await api('/admin/audit');
    set(view, html`<div class="card scroll"><table><tr><th>When</th><th>Admin</th><th>Action</th><th>Detail</th></tr>${logs.map(l => html`<tr><td>${new Date(l.createdAt).toLocaleString()}</td><td>${l.admin || '—'}</td><td>${l.action}</td><td>${l.detail}</td></tr>`)}</table></div>`);
  },
  async settings() {
    const s = await api('/admin/settings');
    set(view, html`<form class="card panel" data-settings><div class="field"><label for="ro">Registration</label><select class="input" id="ro" name="registration_open"><option value="1" ${s.registration_open === '1' ? 'selected' : ''}>Open</option><option value="0" ${s.registration_open === '0' ? 'selected' : ''}>Closed</option></select></div><div class="field"><label for="an">Announcement banner</label><input class="input" id="an" name="announcement" value="${s.announcement}" maxlength="280"></div><div class="field"><label for="gl">Community guidelines</label><textarea class="input" id="gl" name="guidelines" rows="8">${s.guidelines}</textarea></div><button class="btn btn-primary">Save</button></form>`);
    $('[data-settings]', view).onsubmit = e => { e.preventDefault(); put('/admin/settings', Object.fromEntries(new FormData(e.target))).then(() => toast('Saved')).catch(fail); };
  },
  async admins() {
    const { admins } = await api('/admin/admins');
    set(view, html`<form class="card panel" data-admin><h2>Assign a role</h2><p class="muted small">permissions: super admin has all; moderator handles reports and sanctions; support views and verifies.</p><div class="field"><input class="input" name="username" placeholder="username" required aria-label="Username"></div><div class="field"><select class="input" name="role" aria-label="Role"><option value="moderator">Moderator</option><option value="support">Support admin</option><option value="super_admin">Super admin</option><option value="none">Remove role</option></select></div><button class="btn btn-primary">Apply</button></form><div class="card panel">${admins.map(a => html`<div class="setting"><b>@${a.username}</b><span>${a.role}</span></div>`)}</div>`);
    $('[data-admin]', view).onsubmit = e => { e.preventDefault(); put('/admin/admins', Object.fromEntries(new FormData(e.target))).then(() => views.admins()).catch(fail); };
  }
};
const show = () => views[tab]().catch(fail);

async function start() {
  let me;
  try { me = await api('/admin/me'); }
  catch (e) { set(root, html`<div class="admin">${empty('lock', 'Administrators only', e.status === 401 ? 'Log in with an administrator account.' : e.message, html`<a class="btn btn-primary" href="${e.status === 401 ? '/login?next=/admin' : '/home'}">Continue</a>`)}</div>`); return; }
  perms = me.permissions;
  set(root, html`<div class="admin-shell">
    <aside class="admin-side"><a class="brand" href="/home"><img src="/assets/images/logo.png" alt=""><span>AJAIRA</span></a><p class="admin-role">${icon('shield')}${me.role.replace('_', ' ')}</p>
      <nav aria-label="Admin sections">${TABS.filter(t => can(t[2])).map(([k, l, , ic]) => html`<button class="admin-link" data-tab="${k}" aria-selected="${k === tab}">${icon(ic)}<span>${l}</span></button>`)}</nav>
      <div class="admin-foot"><a class="admin-link" href="/home">${icon('arrow-left')}<span>Use as a member</span></a><button class="admin-link" data-theme-toggle>${icon('sun-moon')}<span>Dark / light</span></button><button class="admin-link out" data-out>${icon('log-out')}<span>Log out</span></button></div></aside>
    <main class="admin-main"><h1 data-title></h1><div data-view></div></main></div>`);
  const title = () => $('[data-title]', root).textContent = TABS.find(t => t[0] === tab)[1];
  title();
  view = $('[data-view]', root);
  on(root, 'click', '[data-tab]', (e, b) => { tab = b.dataset.tab; root.querySelectorAll('[data-tab]').forEach(t => t.setAttribute('aria-selected', t === b)); title(); show(); });
  on(root, 'click', '[data-out]', async () => { if (await confirmBox('Log out?', 'You will need your password to come back in.', 'Log out')) { await post('/auth/logout').catch(() => {}); location.assign('/login'); } });
  on(root, 'click', '[data-post]', async (e, b) => { const why = await reason(`${b.dataset.post} post`); if (why) post('/admin/posts/' + b.dataset.id, { action: b.dataset.post, reason: why }).then(show).catch(fail); });
  on(root, 'click', '[data-delete-user]', async (e, b) => { const why = await reason(`Delete @${b.dataset.name} forever`); if (why) post(`/admin/users/${b.dataset.deleteUser}/delete`, { reason: why }).then(() => { toast('Account deleted'); show(); }).catch(fail); });
  on(root, 'click', '[data-verify]', (e, b) => post(`/admin/users/${b.dataset.verify}/verify`, { verified: !!b.dataset.v }).then(show).catch(fail));
  on(root, 'click', '[data-sanction]', async (e, b) => { const why = await reason(`${b.dataset.sanction} account`); if (why) post(`/admin/users/${b.dataset.id}/sanction`, { action: b.dataset.sanction, reason: why, ...(b.dataset.sanction === 'suspend' && { days: 7 }) }).then(show).catch(fail); });
  on(root, 'click', '[data-resolve]', async (e, b) => { const why = await reason('Resolve report'); if (why) post('/admin/reports/' + b.dataset.id, { decision: b.dataset.resolve, reason: why }).then(show).catch(fail); });
  show();
}
start();
