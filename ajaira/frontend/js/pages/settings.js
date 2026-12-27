import { html, set, $, $$, on, ago } from '../utils/dom.js';
import { api, post, put, patch, del } from '../api.js';
import { state, store, emit } from '../state.js';
import { toast, fail, busy, confirmBox, promptBox, userRow, skeletons, modal } from '../components/ui.js';
import { editProfile } from './profile.js';

const toggle = (key, label, hint, checked) => html`<label class="setting"><span><b>${label}</b><br><span class="muted small">${hint}</span></span><input type="checkbox" class="switch" data-key="${key}" ${checked ? 'checked' : ''}></label>`;
const choose = (key, label, value, options) => html`<label class="setting"><b>${label}</b><select class="input" style="width:auto" data-key="${key}">${options.map(([v, l]) => html`<option value="${v}" ${v === value ? 'selected' : ''}>${l}</option>`)}</select></label>`;
const NOTES = { follow: 'New followers', follow_request: 'Follow requests', follow_accept: 'Accepted requests', reaction: 'Post reactions', comment: 'Comments', reply: 'Replies', comment_reaction: 'Comment reactions', mention: 'Mentions', repost: 'Reposts', message: 'Messages' };

export async function render(root) {
  set(root, html`<div class="page-head"><h1>Settings</h1></div>${skeletons(2)}`);
  let prefs, sessions, insights;
  try { [prefs, { sessions }, insights] = await Promise.all([api('/notifications/preferences'), api('/settings/sessions'), api('/settings/insights')]); }
  catch (e) { fail(e); return; }
  const me = state.me, who = [['everyone', 'Everyone'], ['following', 'People I follow'], ['nobody', 'No one']];
  set(root, html`<div class="page-head"><h1>Settings</h1></div>
  <section class="card panel"><h2>Account</h2><div class="setting"><span><b>@${me.username}</b><br><span class="muted small">${me.email}${me.emailVerified ? ' · verified' : ' · not verified'}</span></span><button class="btn btn-secondary btn-sm" data-s="edit">Edit profile</button></div>
    <div class="setting"><b>Appearance</b><button class="btn btn-secondary btn-sm" data-s="theme">Switch light / dark</button></div>
    <div class="setting"><b>Password</b><button class="btn btn-secondary btn-sm" data-s="password">Change</button></div>
    <div class="setting"><b>Session</b><button class="btn btn-secondary btn-sm" data-s="logout">Log out</button></div></section>
  <section class="card panel"><h2>Privacy</h2>${toggle('private', 'Private account', 'Only approved followers see your posts.', me.private)}${toggle('showOnline', 'Show when I’m online', 'Controls your online status and last active time.', me.showOnline)}
    ${choose('messagePermission', 'Who can message me', me.messagePermission, who)}${choose('commentPermission', 'Who can comment', me.commentPermission, [['everyone', 'Everyone'], ['followers', 'Followers'], ['nobody', 'No one']])}${choose('mentionPermission', 'Who can mention me', me.mentionPermission, who)}
    ${['block', 'mute', 'restrict'].map(k => html`<div class="setting"><b>${{ block: 'Blocked', mute: 'Muted', restrict: 'Restricted' }[k]} accounts</b><button class="btn btn-secondary btn-sm" data-list="${k}">Manage</button></div>`)}</section>
  <section class="card panel"><h2>Notifications</h2>${Object.entries(NOTES).map(([k, l]) => html`<label class="setting"><b>${l}</b><input type="checkbox" class="switch" data-note="${k}" ${prefs[k] ? 'checked' : ''}></label>`)}</section>
  <section class="card panel"><h2>Your insights · last 30 days</h2><canvas height="160" aria-label="Chart of reactions, comments and new followers per day" role="img"></canvas></section>
  <section class="card panel"><h2>Where you’re signed in</h2>${sessions.map(s => html`<div class="setting"><span class="small"><b>${s.agent.match(/(Edg|Firefox|Chrome|Safari)/)?.[0].replace('Edg', 'Edge') || 'Device'}</b> on ${s.agent.match(/(Android|iPhone|iPad|Windows|Mac OS X|Linux)/)?.[0] || 'unknown'}<br><span class="muted">Signed in ${ago(s.createdAt)}${s.current ? ' · this device' : ''}</span></span>${s.current ? '' : html`<button class="btn btn-secondary btn-sm" data-revoke="${s.id}">Sign out</button>`}</div>`)}</section>
  <section class="card panel"><h2>Your data</h2><div class="setting"><span><b>Download your data</b><br><span class="muted small">Profile, posts, comments and more as JSON.</span></span><a class="btn btn-secondary btn-sm" href="/api/settings/export" download>Export</a></div>
    <div class="setting"><span><b>Deactivate</b><br><span class="muted small">Hides your account until you log in again.</span></span><button class="btn btn-secondary btn-sm" data-s="deactivate">Deactivate</button></div>
    <div class="setting"><span><b>Delete account</b><br><span class="muted small">Permanently removes your account and content.</span></span><button class="btn btn-danger btn-sm" data-s="delete">Delete</button></div></section>`);

  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10));
  const series = (label, data, color) => ({ label, data: days.map(d => data.find(x => x.d === d)?.n || 0), borderColor: color, backgroundColor: color, tension: .35, pointRadius: 0 });
  const chart = window.Chart && new window.Chart($('canvas', root), { type: 'line', data: { labels: days.map(d => d.slice(5)), datasets: [series('Reactions', insights.reactions, '#635BFF'), series('Comments', insights.comments, '#8B5CF6'), series('New followers', insights.followers, '#14B8A6')] },
    options: { interaction: { mode: 'index', intersect: false }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { ticks: { maxTicksLimit: 8 } } } } });

  root.addEventListener('change', async e => {
    const t = e.target, value = t.type === 'checkbox' ? t.checked : t.value;
    try {
      if (t.dataset.key) { await patch('/profiles/me', { [t.dataset.key]: value }); emit('me:refresh'); }
      else if (t.dataset.note) await put('/notifications/preferences', { type: t.dataset.note, enabled: value });
      else return;
      toast('Saved');
    } catch (err) { fail(err); if (t.type === 'checkbox') t.checked = !t.checked; }
  });
  on(root, 'click', '[data-revoke]', (e, b) => del('/settings/sessions/' + b.dataset.revoke).then(() => b.closest('.setting').remove()).catch(fail));
  on(root, 'click', '[data-list]', async (e, b) => {
    const kind = b.dataset.list, { users } = await api('/follows/list/' + kind);
    const m = modal(b.previousElementSibling.textContent, users.length ? html`${users.map(u => userRow(u, html`<button class="btn btn-secondary btn-sm" data-undo="${u.username}">Remove</button>`))}` : html`<p class="muted">Nobody on this list.</p>`);
    on(m.body, 'click', '[data-undo]', (ev, x) => del(`/users/${x.dataset.undo}/${kind}`).then(() => x.closest('.user-row').remove()).catch(fail));
  });
  on(root, 'click', '[data-s]', async (e, b) => {
    const a = b.dataset.s;
    if (a === 'edit') editProfile(() => {});
    if (a === 'theme') { const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = next; store.set('ajaira-theme', next); }
    if (a === 'logout') window.dispatchEvent(new CustomEvent('logout'));
    if (a === 'password') {
      const m = modal('Change password', html`<form><div class="field"><label for="pc">Current password</label><input class="input" id="pc" type="password" autocomplete="current-password" required></div><div class="field"><label for="pn">New password</label><input class="input" id="pn" type="password" autocomplete="new-password" minlength="8" required></div><button class="btn btn-primary btn-block">Update password</button></form>`);
      $('form', m.el).onsubmit = ev => { ev.preventDefault(); busy($('button.btn', m.el), () => post('/auth/password', { current: $('#pc', m.el).value, password: $('#pn', m.el).value }).then(() => { m.close(); toast('Password changed. Other devices were signed out.'); }).catch(fail)); };
    }
    if (a === 'deactivate' || a === 'delete') {
      if (!await confirmBox(a === 'delete' ? 'Delete your account?' : 'Deactivate your account?', a === 'delete' ? 'This permanently deletes your posts, messages and profile. It cannot be undone.' : 'Your profile and posts are hidden until you log in again.', 'Continue', true)) return;
      const m = modal('Confirm with your password', html`<form><div class="field"><label for="cp">Password</label><input class="input" id="cp" type="password" autocomplete="current-password" required></div><button class="btn btn-danger btn-block">${a === 'delete' ? 'Delete forever' : 'Deactivate'}</button></form>`);
      $('form', m.el).onsubmit = ev => { ev.preventDefault(); post('/settings/' + a, { password: $('#cp', m.el).value }).then(() => location.assign('/')).catch(fail); };
    }
  });
  return () => chart?.destroy();
}
