import { html, el, set, icon, $, on, linkify, ago, plural, copy } from '../utils/dom.js';
import { api, post, del, patch, upload } from '../api.js';
import { state, emit } from '../state.js';
import { avatar, badge, menu, modal, empty, skeletons, fail, toast, confirmBox, busy, userRow, photoPicker, watchPhoto } from '../components/ui.js';
import { report } from '../components/post.js';
import { postList } from './home.js';

export const followButton = (u, rel = {}) => u.id === state.me?.id ? '' : html`<button class="btn btn-sm ${rel.following || rel.requested ? 'btn-secondary' : 'btn-primary'}" data-follow="${u.username}" data-state="${rel.following ? 'following' : rel.requested ? 'requested' : 'none'}">${rel.following ? 'Following' : rel.requested ? 'Requested' : 'Follow'}</button>`;
// Delegated once for the whole app.
export function installFollow() {
  on(document.body, 'click', '[data-follow]', (e, b) => {
    if (!state.me) return;
    busy(b, async () => {
      try {
        const active = b.dataset.state !== 'none';
        const { state: s } = await (active ? del : post)('/follows/' + b.dataset.follow);
        window.dispatchEvent(new CustomEvent('feed:stale'));
        b.dataset.state = s; b.textContent = { following: 'Following', requested: 'Requested', none: 'Follow' }[s];
        b.classList.toggle('btn-primary', s === 'none'); b.classList.toggle('btn-secondary', s !== 'none');
        b.animate([{ transform: 'scale(.92)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
      } catch (err) { fail(err); }
    });
  });
}
async function network(username, kind) {
  const m = modal(kind === 'followers' ? 'Followers' : 'Following', skeletons(1));
  try {
    const { users } = await api(`/users/${username}/${kind}`);
    const own = username === state.me?.username;
    set(m.body, users.length ? html`${users.map(u => userRow(u, html`${state.me ? followButton(u, u) : ''}${own && kind === 'followers' ? html`<button class="btn btn-ghost btn-sm" data-remove="${u.username}">Remove</button>` : ''}`))}` : html`<p class="muted">Nobody yet.</p>`);
    on(m.body, 'click', '[data-remove]', (e, b) => del('/follows/followers/' + b.dataset.remove).then(() => b.closest('.user-row').remove()).catch(fail));
    on(m.body, 'click', 'a[data-link]', () => m.close());
  } catch (e) { m.close(); fail(e); }
}
export function editProfile(done) {
  const me = state.me;
  const m = modal('Edit profile', html`<form novalidate>
    ${photoPicker(me, 'ea')}
    <div class="field"><label for="ec">Cover photo</label><input class="input" id="ec" type="file" accept="image/*"></div>
    <div class="field"><label for="en">Display name</label><input class="input" id="en" name="name" maxlength="60" value="${me.name}"></div>
    <div class="field"><label for="eb">Bio</label><textarea class="input" id="eb" name="bio" maxlength="280">${me.bio}</textarea></div>
    <div class="field"><label for="ew">Website</label><input class="input" id="ew" name="website" placeholder="https://" value="${me.website}"></div>
    <div class="field"><label for="el">Location (optional)</label><input class="input" id="el" name="location" maxlength="80" value="${me.location}"></div>
    <button class="btn btn-primary btn-block">Save profile</button></form>`);
  watchPhoto($('#ea', m.el));
  $('form', m.el).onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    busy(f.lastElementChild, async () => {
      try {
        for (const [input, kind] of [['#ea', 'avatar'], ['#ec', 'cover']]) {
          const file = $(input, f).files[0];
          if (file) { const data = new FormData(); data.append('file', file); await upload('/profiles/me/' + kind, data).promise; }
        }
        await patch('/profiles/me', { name: f.elements.name.value, bio: f.bio.value, website: f.website.value.trim(), location: f.location.value });
        m.close(); toast('Profile saved'); emit('me:refresh'); done();
      } catch (err) { fail(err); }
    });
  };
}

export async function render(root, [username, sub]) {
  set(root, skeletons(2));
  let u;
  try { u = await api('/users/' + encodeURIComponent(username)); }
  catch (e) { set(root, empty('user-x', 'Account unavailable', e.message)); return; }
  const rel = u.relationship;
  const tabs = [['posts', 'Posts'], ['replies', 'Replies'], ['media', 'Media'], ['reposts', 'Reposts'], ...(u.isMe ? [['scheduled', 'Scheduled']] : [])];
  let tab = 'posts', list = null;
  set(root, html`<div class="card" style="margin-bottom:14px;overflow:hidden"><div class="cover">${u.cover && html`<img src="${u.cover}" alt="">`}</div><div class="profile-info">
    <div class="profile-top">${avatar(u, 'lg')}<div style="display:flex;gap:8px;align-items:center">
      ${u.isMe ? html`<button class="btn btn-secondary btn-sm" data-p="edit">Edit profile</button>` : ''}
      ${!u.isMe && state.me && !rel.blocked ? followButton(u, rel) : ''}
      ${u.canMessage ? html`<button class="btn btn-secondary btn-sm" data-p="message">${icon('mail')}Message</button>` : ''}
      ${rel.blocked ? html`<button class="btn btn-danger btn-sm" data-p="unblock">Unblock</button>` : ''}
      <button class="icon-btn" data-p="more" aria-label="More actions" aria-haspopup="menu">${icon('ellipsis')}</button></div></div>
    <h1 style="font-size:1.5rem;margin-top:10px">${u.name}${badge(u)}</h1><p class="muted">@${u.username}${rel.followsYou ? ' · Follows you' : ''}</p>
    ${u.bio && html`<p style="margin-top:10px;white-space:pre-wrap">${linkify(u.bio)}</p>`}
    <p class="muted small" style="display:flex;gap:14px;flex-wrap:wrap;margin-top:8px">${u.location && html`<span>📍 ${u.location}</span>`}${/^https?:\/\//.test(u.website) && html`<a href="${u.website}" target="_blank" rel="noopener noreferrer nofollow">🔗 ${u.website.replace(/^https?:\/\//, '')}</a>`}<span>Joined ${new Date(u.joinedAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span></p>
    <div class="stats"><span><b>${u.posts}</b> posts</span><button data-p="followers"><b>${u.followers}</b>followers</button><button data-p="following"><b>${u.following}</b>following</button></div>
    ${u.mutual.length ? html`<p class="muted small" style="margin-top:8px">Followed by ${u.mutual.map(x => x.name).join(', ')}, who you follow</p>` : ''}
  </div></div><div data-body></div>`);
  const body = $('[data-body]', root);
  if (!u.canView) { set(body, rel.blocked ? empty('ban', 'You blocked this account', 'Unblock to see their posts.') : empty('lock', 'This account is private', 'Follow to see posts once your request is approved.')); }
  else {
    set(body, html`<div class="tabs" role="tablist">${tabs.map(([k, l]) => html`<button class="tab" role="tab" data-tab="${k}" aria-selected="${k === tab}">${l}</button>`)}</div><div data-list></div>`);
    const box = $('[data-list]', body);
    const open = async () => {
      list?.stop(); list = null; set(box, '');
      if (tab === 'scheduled' || tab === 'replies') {
        set(box, skeletons(1));
        try {
          const data = await api(tab === 'scheduled' ? '/posts/scheduled' : `/users/${u.username}/posts?tab=replies`);
          const items = data.posts || data.replies;
          set(box, items.length ? html`${items.map(i => html`<div class="card panel"><p style="white-space:pre-wrap">${linkify(i.body || '(media only)')}</p><p class="muted small">${tab === 'scheduled' ? html`Publishes ${new Date(i.publishAt).toLocaleString()} · <button data-cancel="${i.id}"><b>Cancel</b></button>` : html`${ago(i.createdAt)} · <a href="/post/${i.postId}" data-link><b>View post</b></a>`}</p></div>`)}` : empty('message-square', 'Nothing yet', tab === 'scheduled' ? 'Use the calendar button in the composer.' : 'Replies will show up here.'));
        } catch (e) { fail(e); }
        return;
      }
      list = postList(box, () => `/users/${u.username}/posts?tab=${tab}`, () => empty('image', 'Nothing here yet', u.isMe ? 'Your posts will appear here.' : `@${u.username} has not posted here yet.`));
    };
    on(body, 'click', '[data-tab]', (e, b) => { tab = b.dataset.tab; body.querySelectorAll('[data-tab]').forEach(t => t.setAttribute('aria-selected', t === b)); open(); });
    on(body, 'click', '[data-cancel]', (e, b) => del('/posts/' + b.dataset.cancel).then(open).catch(fail));
    open();
  }
  const again = () => window.dispatchEvent(new CustomEvent('navigate', { detail: location.pathname }));
  const relate = (kind, on_) => (on_ ? post : del)(`/users/${u.username}/${kind}`).then(() => { window.dispatchEvent(new CustomEvent('feed:stale')); toast(`${on_ ? '' : 'Un'}${kind === 'block' ? 'blocked' : kind === 'mute' ? 'muted' : 'restricted'} @${u.username}`); again(); }).catch(fail);
  on(root, 'click', '[data-p]', async (e, b) => {
    const a = b.dataset.p;
    if (a === 'edit') editProfile(again);
    if (a === 'followers' || a === 'following') state.me ? network(u.username, a) : toast('Log in to see this list', 'info');
    if (a === 'unblock') relate('block', false);
    if (a === 'message') post('/conversations', { username: u.username }).then(r => window.dispatchEvent(new CustomEvent('navigate', { detail: '/messages/' + r.id }))).catch(fail);
    if (a === 'more') menu(b, [
      { label: 'Copy profile link', icon: 'link', run: () => copy(`${location.origin}/u/${u.username}`).then(() => toast('Link copied'), () => toast('Could not copy', 'error')) },
      navigator.share && { label: 'Share profile', icon: 'share-2', run: () => navigator.share({ title: u.name + ' on AJAIRA', url: `${location.origin}/u/${u.username}` }).catch(() => {}) },
      ...(!u.isMe && state.me ? [
        { label: rel.muted ? 'Unmute' : 'Mute', icon: 'volume-x', run: () => relate('mute', !rel.muted) },
        { label: rel.restricted ? 'Remove restriction' : 'Restrict', icon: 'shield', run: () => relate('restrict', !rel.restricted) },
        !rel.blocked && { label: 'Block', icon: 'ban', danger: true, run: async () => { if (await confirmBox(`Block @${u.username}?`, 'You will not see each other, and follows are removed.', 'Block', true)) relate('block', true); } },
        { label: 'Report', icon: 'flag', danger: true, run: () => report('user', u.id) }] : [])
    ]);
  });
  if (sub === 'followers' || sub === 'following') network(u.username, sub);
  return () => list?.stop();
}
