import { html, el, set, icon, $, $$, on, ago, linkify, sized, plural, uid, copy } from '../utils/dom.js';
import { api, post as send, put, del, patch } from '../api.js';
import { state, listen } from '../state.js';
import { watchPosts } from '../socket.js';
import { toast, fail, busy, modal, confirmBox, promptBox, menu, avatar, who, userRow, lightbox, emojiMenu } from './ui.js';

export const REACTIONS = { like: ['👍', 'Like'], love: ['❤️', 'Love'], care: ['🤗', 'Care'], haha: ['😂', 'Haha'], wow: ['😮', 'Wow'], sad: ['😢', 'Sad'], fire: ['🔥', 'Fire'] };
const total = r => Object.values(r).reduce((a, b) => a + b, 0);
const cache = new Map(); // id → latest post data, so every copy on screen stays in step

const needLogin = () => {
  if (state.me) return false;
  modal('Join AJAIRA', html`<p class="muted">Create a free account to react, comment and follow.</p><p style="display:flex;gap:10px;margin-top:18px"><a class="btn btn-primary" href="/register" data-link data-close>Join AJAIRA</a><a class="btn btn-secondary" href="/login" data-link data-close>Log in</a></p>`);
  return true;
};
const mediaGrid = p => p.media.length ? html`<div class="media n${p.media.length}">${p.media.map((m, i) => m.type === 'video'
  ? html`<video src="${m.url}" controls playsinline preload="metadata" aria-label="${m.alt || 'Video'}"></video>`
  : html`<img src="${sized(m.url, p.media.length > 1 ? 640 : 1280)}" alt="${m.alt || 'Photo by ' + p.author.name}" loading="lazy" data-i="${i}" ${m.width ? html`width="${m.width}" height="${m.height}"` : ''}>`)}</div>` : '';
const pollView = p => {
  if (!p.poll) return '';
  const results = p.poll.options[0].votes !== null, sum = p.poll.options.reduce((a, o) => a + (o.votes || 0), 0);
  return html`<div class="poll">${p.poll.options.map(o => {
    const pct = results && sum ? Math.round(o.votes / sum * 100) : 0;
    return html`<button class="poll-option ${p.poll.voted === o.id ? 'voted' : ''}" data-vote="${o.id}" ${p.poll.voted || p.poll.closed ? 'disabled' : ''}>${results && html`<i style="transform:scaleX(${pct / 100})"></i>`}<span>${o.label}</span>${results && html`<span>${pct}%</span>`}</button>`;
  })}<span class="muted small">${results ? plural(sum, 'vote') + ' · ' : ''}${p.poll.closed ? 'Poll closed' : 'Closes ' + new Date(p.poll.expiresAt).toLocaleString()}</span></div>`;
};
const counts = p => {
  const top = Object.entries(p.reactions).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return html`<button data-act="reactors">${total(p.reactions) ? html`<span>${top.map(([t]) => REACTIONS[t][0])}</span><span class="num">${total(p.reactions)}</span>` : ''}</button>
    <span>${p.comments ? html`<button data-act="comment">${plural(p.comments, 'comment')}</button>` : ''} ${p.reposts ? ' · ' + plural(p.reposts, 'repost') : ''}</span>`;
};
const reactButton = p => {
  const [emoji, label] = REACTIONS[p.myReaction] || [];
  return html`${emoji ? html`<span class="emoji">${emoji}</span>` : icon('thumbs-up')}<span class="action-label">${label || 'Like'}</span>`;
};
const quote = o => html`<div class="quote" data-open="${o.id}"><div class="post-head">${avatar(o.author, 'sm')}${who(o.author, '@' + o.author.username + ' · ' + ago(o.createdAt))}</div>${o.body && html`<div class="post-body">${linkify(o.body)}</div>`}${mediaGrid(o)}</div>`;

function markup(p) {
  const pure = p.isRepost && !p.body;
  const d = pure && p.original ? p.original : p; // a plain repost shows (and acts on) the original
  return html`<article class="card post" data-id="${d.id}" data-wrapper="${p.id}">
    ${pure ? html`<div class="context">${icon('repeat-2')}<a href="/u/${p.author.username}" data-link>${p.mine ? 'You' : p.author.name} reposted</a></div>` : ''}
    ${d.pinned ? html`<div class="context">${icon('pin')}Pinned</div>` : ''}
    <header class="post-head"><a href="/u/${d.author.username}" data-link tabindex="-1">${avatar(d.author)}</a>
      ${who(d.author, html`@${d.author.username} · <time datetime="${d.createdAt}" title="${new Date(d.createdAt).toLocaleString()}">${ago(d.createdAt)}</time>${d.editedAt ? ' · edited' : ''}${d.visibility !== 'public' ? ' · ' + (d.visibility === 'only_me' ? 'Only me' : 'Followers') : ''}`)}
      <button class="icon-btn" data-act="more" aria-label="Post options" aria-haspopup="menu">${icon('ellipsis')}</button></header>
    ${d.body && html`<div class="post-body">${linkify(d.body)}</div>`}
    ${mediaGrid(d)}${pollView(d)}
    ${d.isRepost ? (d.original ? quote(d.original) : html`<div class="quote muted" style="padding-bottom:12px">The original post is unavailable.</div>`) : ''}
    <div class="counts">${counts(d)}</div>
    <div class="actions">
      <div class="react-wrap"><button class="action ${d.myReaction ? 'on' : ''}" data-act="react" aria-pressed="${!!d.myReaction}" aria-label="React. Press and hold, or use arrow up, for more reactions">${reactButton(d)}</button></div>
      <button class="action" data-act="comment">${icon('message-circle')}<span class="action-label">Comment</span></button>
      <button class="action ${d.reposted ? 'on' : ''}" data-act="repost" aria-haspopup="menu">${icon('repeat-2')}<span class="action-label">Repost</span></button>
      <button class="action ${d.bookmarked ? 'on saved' : ''}" data-act="save" aria-pressed="${d.bookmarked}" aria-label="Save">${icon('bookmark')}<span class="action-label">${d.bookmarked ? 'Saved' : 'Save'}</span></button>
    </div></article>`;
}
export function postCard(p) {
  const d = p.isRepost && !p.body && p.original ? p.original : p;
  cache.set(d.id, d);
  const node = el(markup(p));
  node.wrapper = p;
  node.rendered = JSON.stringify(d);
  $$('.media img', node).forEach(img => img.complete ? img.classList.add('ready') : img.addEventListener('load', () => img.classList.add('ready'), { once: true }));
  return node;
}
export function appendPosts(list, posts, seen) {
  for (const p of posts) if (!seen?.has(p.id)) { seen?.add(p.id); const node = postCard(p); node.classList.add('enter'); list.append(node); }
  if (state.me) watchPosts(posts.map(p => p.isRepost && !p.body && p.original ? p.original.id : p.id));
}
const copies = id => $$(`.post[data-id="${id}"]`);
function paint(id, animate) {
  const d = cache.get(id);
  for (const node of copies(id)) {
    set($(':scope > .counts', node), counts(d));
    if (animate) $('.counts .num', node)?.classList.add('tick');
    const b = $(':scope > .actions [data-act=react]', node);
    b.classList.toggle('on', !!d.myReaction); b.setAttribute('aria-pressed', !!d.myReaction); set(b, reactButton(d));
    if (animate) $('.emoji', b)?.classList.add('pop');
  }
}
// Optimistic: show the result now, roll back if the server refuses.
async function react(id, type) {
  if (needLogin()) return;
  const d = cache.get(id), before = { myReaction: d.myReaction, reactions: { ...d.reactions } };
  if (d.myReaction) { d.reactions[d.myReaction]--; if (!d.reactions[d.myReaction]) delete d.reactions[d.myReaction]; }
  d.myReaction = type;
  if (type) d.reactions[type] = (d.reactions[type] || 0) + 1;
  paint(id, true);
  try { const r = type ? await put(`/reactions/${id}`, { type }) : await del(`/reactions/${id}`); Object.assign(d, r); paint(id); }
  catch (e) { Object.assign(d, before); paint(id); fail(e); }
}
listen('post:reactions', ({ postId, reactions }) => { const d = cache.get(postId); if (d) { d.reactions = reactions; paint(postId, true); } });

/* Reaction picker: hover on desktop, long-press on touch, ArrowUp on keyboard. */
let picker = null, showTimer, hideTimer, pressTimer, longPressed = false;
const closePicker = () => { picker?.remove(); picker = null; };
function openPicker(wrap, id, focus) {
  if (picker?.parentElement === wrap) return;
  closePicker();
  picker = el(html`<div class="picker" role="menu" aria-label="Reactions">${Object.entries(REACTIONS).map(([t, [e, label]], i) => html`<button role="menuitem" data-type="${t}" aria-label="${label}" style="animation-delay:${i * 25}ms">${e}<span>${label}</span></button>`)}</div>`);
  wrap.append(picker);
  const opened = Date.now();
  picker.addEventListener('click', e => { const b = e.target.closest('button'); e.stopPropagation(); if (b && Date.now() - opened > 250) { closePicker(); react(id, b.dataset.type); } });
  picker.addEventListener('keydown', e => {
    const all = $$('button', picker), i = all.indexOf(document.activeElement);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); all[(i + (e.key === 'ArrowRight' ? 1 : 6)) % 7].focus(); }
    if (e.key === 'Escape') { closePicker(); $('[data-act=react]', wrap).focus(); }
  });
  if (focus) $('button', picker).focus();
}
document.addEventListener('pointerdown', e => { if (picker && !picker.parentElement.contains(e.target)) closePicker(); });

/* Comments */
let replyTo = null;
function commentNode(c, byParent) {
  const kids = byParent.get(c.id) || [], mineType = c.myReaction;
  return html`<div class="comment" data-cid="${c.id}"><a href="/u/${c.author.username}" data-link tabindex="-1">${avatar(c.author, 'sm')}</a><div>
    <div class="bubble"><a href="/u/${c.author.username}" data-link><b>${c.author.name}</b></a><div class="comment-text">${linkify(c.body)}</div></div>
    <div class="comment-meta"><span>${ago(c.createdAt)}${c.editedAt ? ' · edited' : ''}</span>
      <button data-c="like" class="${mineType ? 'on' : ''}">${mineType ? REACTIONS[mineType].join(' ') : 'Like'}${total(c.reactions) ? ' · ' + total(c.reactions) : ''}</button>
      <button data-c="reply" data-name="${c.author.username}">Reply</button><button data-c="menu" aria-label="Comment options">•••</button></div>
    ${kids.length ? html`<button class="small muted" data-c="toggle">▾ ${kids.length === 1 ? '1 reply' : kids.length + ' replies'}</button><div class="replies">${kids.map(k => commentNode(k, byParent))}</div>` : ''}
  </div></div>`;
}
async function loadComments(box, id) {
  try {
    const { comments } = await api(`/posts/${id}/comments`);
    const byParent = new Map();
    for (const c of comments) (byParent.get(c.parentId || 0) || byParent.set(c.parentId || 0, []).get(c.parentId || 0)).push(c);
    box.comments = comments;
    const post = cache.get(id);
    if (post && post.comments !== comments.length && comments.length < 500) { post.comments = comments.length; paint(id); }
    set($('.thread', box), html`${(byParent.get(0) || []).map(c => commentNode(c, byParent))}${comments.length ? '' : html`<p class="muted small" style="margin-bottom:10px">No comments yet. Start the conversation.</p>`}`);
  } catch (e) { fail(e, () => loadComments(box, id)); }
}
export async function toggleComments(node, force) {
  const id = Number(node.dataset.id);
  let box = $(':scope > .comments', node);
  if (box) { if (!force) box.remove(); return; }
  box = el(html`<section class="comments" aria-label="Comments"><div class="thread"><div class="skeleton" style="height:44px;margin-bottom:10px"></div></div>
    ${state.me ? html`<form class="comment-form">${avatar(state.me, 'sm')}<input class="input" name="body" maxlength="1000" placeholder="Write a comment… use @ to mention" autocomplete="off" aria-label="Comment"><button type="button" class="icon-btn" data-c="emoji" aria-label="Emoji">${icon('smile')}</button><button class="icon-btn" aria-label="Send comment">${icon('send')}</button></form>` : html`<p class="small"><a href="/login" data-link><b>Log in</b></a> to join the conversation.</p>`}</section>`);
  node.append(box);
  replyTo = null;
  const form = $('form', box);
  if (form) form.onsubmit = async e => {
    e.preventDefault();
    const input = form.body, body = input.value.trim();
    if (!body) return;
    await busy(form.lastElementChild, async () => {
      try {
        await send(`/posts/${id}/comments`, { body, parentId: form.parentId || null });
        input.value = ''; input.placeholder = 'Write a comment… use @ to mention'; form.parentId = null;
        cache.get(id).comments++; paint(id);
        await loadComments(box, id);
      } catch (err) { fail(err); }
    });
  };
  await loadComments(box, id);
}
async function commentAction(box, target, id) {
  const act = target.dataset.c, form = $('form', box);
  if (act === 'toggle') { const r = target.nextElementSibling; r.hidden = !r.hidden; target.textContent = (r.hidden ? '▸ Show ' : '▾ ') + 'replies'; return; }
  if (act === 'emoji') return emojiMenu(target, form.body);
  if (needLogin()) return;
  const cid = Number(target.closest('.comment').dataset.cid), c = box.comments.find(x => x.id === cid);
  const refresh = () => loadComments(box, id);
  if (act === 'reply') { form.parentId = cid; form.body.value = '@' + target.dataset.name + ' '; form.body.placeholder = 'Replying…'; form.body.focus(); return; }
  const set_ = type => (type ? put(`/comments/${cid}/reaction`, { type }) : del(`/comments/${cid}/reaction`)).then(refresh).catch(fail);
  if (act === 'like') return set_(c.myReaction ? null : 'like');
  menu(target, [
    ...Object.entries(REACTIONS).slice(1).map(([t, [e, l]]) => ({ label: `${e}  ${l}`, run: () => set_(t) })),
    c.mine && { label: 'Edit', icon: 'pencil', run: async () => { const v = await promptBox('Edit comment', { label: 'Comment', value: c.body, max: 1000, multiline: true }); if (v) patch(`/comments/${cid}`, { body: v }).then(refresh).catch(fail); } },
    c.canDelete && { label: 'Delete', icon: 'trash-2', danger: true, run: async () => { if (await confirmBox('Delete comment?', 'Replies to it are removed too.', 'Delete', true)) del(`/comments/${cid}`).then(refresh).catch(fail); } },
    !c.mine && { label: 'Report', icon: 'flag', run: () => report('comment', cid) }
  ]);
}

export function report(targetType, targetId) {
  if (needLogin()) return;
  const reasons = { spam: 'Spam', harassment: 'Harassment or bullying', hate: 'Hate speech', violence: 'Violence or threats', nudity: 'Nudity or sexual content', child_safety: 'Child safety', self_harm: 'Self-harm or suicide', impersonation: 'Impersonation', other: 'Something else' };
  const m = modal('Report', html`<form><div class="field"><label for="rr">Reason</label><select class="input" id="rr" name="reason">${Object.entries(reasons).map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select></div><div class="field"><label for="rd">Details (optional)</label><textarea class="input" id="rd" name="details" maxlength="500"></textarea></div><button class="btn btn-primary btn-block">Send report</button></form>`);
  $('form', m.el).onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    try { await send('/reports', { targetType, targetId, reason: f.reason.value, details: f.details.value }); m.close(); toast('Thank you. Our moderators will review it.'); } catch (err) { fail(err); }
  };
}
export async function userList(title, path) {
  const m = modal(title, html`<div class="skeleton" style="height:120px"></div>`);
  try {
    const { users } = await api(path);
    set(m.body, users.length ? html`${users.map(u => userRow(u, u.type && html`<span style="font-size:1.3rem">${REACTIONS[u.type][0]}</span>`))}` : html`<p class="muted">Nobody here yet.</p>`);
    on(m.body, 'click', 'a[data-link]', () => m.close());
  } catch (e) { m.close(); fail(e); }
}
// The home feed is kept off-screen while you browse. When you return, redraw cards that changed elsewhere.
export function syncCards(nodes) {
  for (const root of nodes) for (const node of root.querySelectorAll('.post')) {
    const id = Number(node.dataset.id), latest = cache.get(id), w = node.wrapper;
    if (!latest || !w || JSON.stringify(latest) === node.rendered) continue;
    const fresh = postCard(w.id === id ? latest : { ...w, original: latest });
    const comments = node.querySelector(':scope > .comments');
    if (comments) fresh.append(comments);
    node.replaceWith(fresh);
  }
}
// Deleting, hiding, muting or following changes what belongs in a feed, so the kept copy is discarded.
const stale = () => window.dispatchEvent(new CustomEvent('feed:stale'));
const remove = node => { stale(); node.classList.add('removing'); setTimeout(() => node.remove(), 260); };
const refreshCard = (node, p) => node.replaceWith(postCard(p));

function moreMenu(anchor, node) {
  if (needLogin()) return;
  const id = Number(node.dataset.id), d = cache.get(id);
  const hide = less => send(`/posts/${id}/hide`, { lessLikeThis: less }).then(() => { const next = node.nextSibling, parent = node.parentNode; remove(node); toast('Post hidden', 'info', { label: 'Undo', run: () => del(`/posts/${id}/hide`).then(() => { stale(); node.classList.remove('removing'); parent.insertBefore(node, next?.isConnected ? next : null); }).catch(fail) }); }).catch(fail);
  menu(anchor, [
    { label: 'Open post', icon: 'maximize-2', run: () => window.dispatchEvent(new CustomEvent('navigate', { detail: `/post/${id}` })) },
    { label: 'Copy link', icon: 'link', run: () => copy(`${location.origin}/post/${id}`).then(() => toast('Link copied'), () => toast('Could not copy the link', 'error')) },
    { label: 'Send in a message', icon: 'send', run: () => shareInChat(id) },
    d.bookmarked && { label: 'Add to collection', icon: 'folder-plus', run: () => addToCollection(id) },
    d.mine && { label: 'Edit', icon: 'pencil', run: async () => { const v = await promptBox('Edit post', { label: 'Text', value: d.body, max: 2000, multiline: true, required: false }); if (v !== null) patch(`/posts/${id}`, { body: v }).then(p => { refreshCard(node, p); toast('Post updated'); }).catch(fail); } },
    d.mine && { label: d.pinned ? 'Unpin from profile' : 'Pin to profile', icon: 'pin', run: () => send(`/posts/${id}/pin`).then(() => { d.pinned = !d.pinned; refreshCard(node, d); toast(d.pinned ? 'Pinned' : 'Unpinned'); }).catch(fail) },
    d.mine && { label: 'Delete', icon: 'trash-2', danger: true, run: async () => { if (await confirmBox('Delete post?', 'This cannot be undone.', 'Delete', true)) del(`/posts/${id}`).then(() => { copies(id).forEach(remove); toast('Post deleted'); }).catch(fail); } },
    !d.mine && { label: 'See more like this', icon: 'sparkles', run: () => send(`/posts/${id}/more`).then(() => toast('We will show you more like this')).catch(fail) },
    !d.mine && { label: 'See less like this', icon: 'thumbs-down', run: () => hide(true) },
    !d.mine && { label: 'Hide post', icon: 'eye-off', run: () => hide(false) },
    !d.mine && { label: `Mute @${d.author.username}`, icon: 'volume-x', run: () => send(`/users/${d.author.username}/mute`).then(() => { remove(node); toast('Muted. Manage this in Settings.'); }).catch(fail) },
    !d.mine && { label: 'Report', icon: 'flag', danger: true, run: () => report('post', id) }
  ]);
}
async function shareInChat(postId) {
  try {
    const { conversations } = await api('/conversations');
    const m = modal('Send in a message', conversations.length ? html`${conversations.map(c => html`<button class="user-row btn-block" data-c="${c.id}">${avatar(c.user)}<b>${c.user.name}</b></button>`)}` : html`<p class="muted">Start a conversation first from someone’s profile.</p>`);
    on(m.body, 'click', '[data-c]', (e, b) => send(`/conversations/${b.dataset.c}/messages`, { body: `${location.origin}/post/${postId}`, clientId: uid() }).then(() => { m.close(); toast('Sent'); }).catch(fail));
  } catch (e) { fail(e); }
}
async function addToCollection(postId) {
  const { collections } = await api('/bookmarks/collections');
  const m = modal('Add to collection', html`${collections.map(c => html`<button class="user-row btn-block" data-c="${c.id}">${icon('folder')}<b>${c.name}</b></button>`)}<button class="btn btn-secondary btn-block" data-new>${icon('plus')}New collection</button>`);
  const addTo = cid => put(`/bookmarks/collections/${cid}/${postId}`).then(() => { m.close(); toast('Added to collection'); }).catch(fail);
  on(m.body, 'click', '[data-c]', (e, t) => addTo(t.dataset.c));
  $('[data-new]', m.body).onclick = async () => { const name = await promptBox('New collection', { label: 'Name', max: 60 }); if (name) send('/bookmarks/collections', { name }).then(r => addTo(r.id)).catch(fail); };
}

/* One delegated set of listeners serves every post on every page. */
export function installPostEvents(root) {
  const clickTimers = new WeakMap();
  on(root, 'click', '.post', (e, node) => {
    const id = Number(node.dataset.id), t = e.target;
    const comment = t.closest('[data-c]');
    if (comment && t.closest('.comments')) return commentAction(t.closest('.comments'), comment, id);
    const vote = t.closest('[data-vote]');
    if (vote) return needLogin() || send(`/posts/${id}/vote`, { optionId: Number(vote.dataset.vote) }).then(p => refreshCard(node, p)).catch(fail);
    const img = t.closest('.media img');
    if (img) {
      // Single tap opens the viewer; double tap sends Love.
      const d = cache.get(id), source = img.closest('.quote') ? d.original : d;
      if (clickTimers.has(img)) {
        clearTimeout(clickTimers.get(img)); clickTimers.delete(img);
        const burst = el('<span class="burst" aria-hidden="true">❤️</span>'); img.closest('.media').append(burst); setTimeout(() => burst.remove(), 800);
        if (d.myReaction !== 'love') react(id, 'love');
      } else clickTimers.set(img, setTimeout(() => { clickTimers.delete(img); lightbox(source.media, Number(img.dataset.i)); }, 260));
      return;
    }
    const act = t.closest('[data-act]');
    if (!act) {
      const q = t.closest('.quote[data-open]');
      if (q && !t.closest('a,video')) window.dispatchEvent(new CustomEvent('navigate', { detail: `/post/${q.dataset.open}` }));
      return;
    }
    const d = cache.get(id), a = act.dataset.act;
    if (a === 'react') { if (longPressed) { longPressed = false; return; } clearTimeout(showTimer); closePicker(); return react(id, d.myReaction ? null : 'like'); }
    if (a === 'comment') return toggleComments(node);
    if (a === 'more') return moreMenu(act, node);
    if (needLogin()) return;
    if (a === 'reactors') return userList('Reactions', `/posts/${id}/reactions`);
    if (a === 'save') {
      const next = !d.bookmarked;
      const apply = v => { d.bookmarked = v; copies(id).forEach(n => { const b = $('[data-act=save]', n); b.classList.toggle('on', v); b.classList.toggle('saved', v); b.setAttribute('aria-pressed', v); $('.action-label', b).textContent = v ? 'Saved' : 'Save'; }); };
      apply(next);
      return (next ? put : del)(`/bookmarks/${id}`).then(() => toast(next ? 'Saved to bookmarks' : 'Removed from bookmarks')).catch(err => { apply(!next); fail(err); });
    }
    if (a === 'repost') {
      const done = (on_, msg) => { d.reposted = on_; d.reposts += on_ ? 1 : -1; paint(id); $$('[data-act=repost]', node).forEach(b => b.classList.toggle('on', on_)); toast(msg); };
      menu(act, d.reposted ? [{ label: 'Undo repost', icon: 'undo-2', run: () => del(`/reposts/${id}`).then(() => done(false, 'Repost removed')).catch(fail) }] : [
        { label: 'Repost', icon: 'repeat-2', run: () => send(`/reposts/${id}`, {}).then(() => done(true, 'Reposted')).catch(fail) },
        { label: 'Quote', icon: 'pen-line', run: async () => { const q = await promptBox('Quote repost', { label: 'Add your thoughts', max: 2000, multiline: true, submit: 'Post' }); if (q) send(`/reposts/${id}`, { quote: q }).then(() => done(true, 'Quote posted')).catch(fail); } }
      ]);
    }
  });
  root.addEventListener('pointerover', e => {
    const wrap = e.target.closest('.react-wrap');
    if (!wrap || e.pointerType !== 'mouse' || !state.me) return;
    clearTimeout(hideTimer);
    if (!wrap.contains(e.relatedTarget)) showTimer = setTimeout(() => openPicker(wrap, Number(wrap.closest('.post').dataset.id)), 450);
  });
  root.addEventListener('pointerout', e => {
    const wrap = e.target.closest('.react-wrap');
    if (!wrap || e.pointerType !== 'mouse' || wrap.contains(e.relatedTarget)) return;
    clearTimeout(showTimer); hideTimer = setTimeout(closePicker, 300);
  });
  root.addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-act=react]');
    if (!b || e.pointerType === 'mouse' || !state.me) return;
    longPressed = false;
    pressTimer = setTimeout(() => { longPressed = true; navigator.vibrate?.(15); openPicker(b.parentElement, Number(b.closest('.post').dataset.id)); }, 420);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointermove']) root.addEventListener(type, e => { if (type !== 'pointermove' || Math.abs(e.movementY) > 6) clearTimeout(pressTimer); });
  root.addEventListener('contextmenu', e => e.target.closest('[data-act=react]') && e.preventDefault());
  root.addEventListener('keydown', e => {
    const b = e.target.closest('[data-act=react]');
    if (b && e.key === 'ArrowUp') { e.preventDefault(); if (!needLogin()) openPicker(b.parentElement, Number(b.closest('.post').dataset.id), true); }
  });
}
