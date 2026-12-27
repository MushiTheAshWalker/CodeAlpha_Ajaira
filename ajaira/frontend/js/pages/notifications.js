import { html, set, icon, $, on, ago } from '../utils/dom.js';
import { api, post, del } from '../api.js';
import { state, listen, emit } from '../state.js';
import { avatar, empty, skeletons, errorState, fail, userRow } from '../components/ui.js';
import { REACTIONS } from '../components/post.js';

const text = n => ({ follow: 'started following you', follow_request: 'asked to follow you', follow_accept: 'accepted your follow request', reaction: `reacted ${REACTIONS[n.text]?.[0] || ''} to your post`, comment: 'commented on your post', reply: 'replied to your comment', comment_reaction: `reacted ${REACTIONS[n.text]?.[0] || ''} to your comment`, mention: 'mentioned you', repost: 'reposted your post', message: 'sent you a message' }[n.type] || '');
export const noteLink = n => n.postId ? `/post/${n.postId}` : n.type === 'follow_request' ? '/notifications' : n.actor ? `/u/${n.actor.username}` : '/notifications';
export const noteText = n => n.type === 'system' ? n.text : `${n.actor?.name} ${text(n)}`;

export async function render(root) {
  set(root, html`<div class="page-head"><h1>Notifications</h1><button class="btn btn-ghost btn-sm" data-all>Mark all as read</button></div><div data-requests></div><div data-list>${skeletons(2)}</div>`);
  const list = $('[data-list]', root);
  let items = [], next = null;
  // Group reactions on the same post: "Amy and 3 others reacted…"
  const groups = () => items.reduce((acc, n) => {
    const g = n.type === 'reaction' && acc.find(x => x.type === 'reaction' && x.postId === n.postId && x.read === n.read);
    if (g) { g.ids.push(n.id); g.others++; } else acc.push({ ...n, ids: [n.id], others: 0 });
    return acc;
  }, []);
  const draw = () => set(list, items.length ? html`<div class="card" style="overflow:hidden">${groups().map(n => html`<div class="note ${n.read ? '' : 'unread'}"><a href="${noteLink(n)}" data-link data-open="${n.ids.join(',')}">${n.actor ? avatar(n.actor) : html`<span class="avatar">${icon('shield')}</span>`}
      <span>${n.type === 'system' ? n.text : html`<b>${n.actor?.name}</b>${n.others ? ` and ${n.others} other${n.others > 1 ? 's' : ''}` : ''} ${text(n)}`}<br><span class="muted small">${ago(n.createdAt)}</span></span></a>
      <button class="icon-btn" data-del="${n.ids.join(',')}" aria-label="Delete notification">${icon('x')}</button></div>`)}</div>${next ? html`<p style="text-align:center;margin-top:12px"><button class="btn btn-secondary" data-more>Load more</button></p>` : ''}`
    : empty('bell', 'All quiet', 'When people interact with you, you will see it here.'));
  const load = async (cursor) => {
    try {
      const data = await api('/notifications' + (cursor ? '?cursor=' + cursor : ''));
      items = cursor ? [...items, ...data.notifications] : data.notifications; next = data.next; draw();
    } catch (e) { errorState(list, e, () => load()); }
  };
  const requests = async () => {
    try {
      const { users } = await api('/follows/requests');
      set($('[data-requests]', root), users.length ? html`<section class="card panel"><h2>Follow requests</h2>${users.map(u => userRow(u, html`<button class="btn btn-primary btn-sm" data-answer="1" data-id="${u.id}">Accept</button><button class="btn btn-secondary btn-sm" data-answer="0" data-id="${u.id}">Decline</button>`))}</section>` : '');
    } catch (e) { fail(e); }
  };
  on(root, 'click', '[data-answer]', (e, b) => post('/follows/requests/' + b.dataset.id, { accept: b.dataset.answer === '1' }).then(requests).catch(fail));
  on(root, 'click', '[data-more]', () => load(next));
  on(root, 'click', '[data-open]', (e, a) => { a.dataset.open.split(',').forEach(id => { const n = items.find(x => x.id == id); if (n && !n.read) { n.read = true; post(`/notifications/${id}/read`).then(() => emit('me:refresh')).catch(() => {}); } }); });
  on(root, 'click', '[data-del]', async (e, b) => {
    const ids = b.dataset.del.split(',');
    try { await Promise.all(ids.map(id => del('/notifications/' + id))); items = items.filter(n => !ids.includes(String(n.id))); draw(); emit('me:refresh'); } catch (err) { fail(err); }
  });
  on(root, 'click', '[data-all]', () => post('/notifications/read').then(() => { items.forEach(n => n.read = true); draw(); emit('me:refresh'); }).catch(fail));
  requests(); load();
  return listen('notification', n => { items = [n, ...items]; draw(); if (n.type === 'follow_request') requests(); });
}
