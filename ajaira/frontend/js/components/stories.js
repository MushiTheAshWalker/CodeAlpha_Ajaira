import { html, el, set, icon, $, $$, on, ago } from '../utils/dom.js';
import { api, post, del, upload } from '../api.js';
import { state } from '../state.js';
import { toast, fail, avatar, modal, confirmBox } from './ui.js';
import { userList } from './post.js';

function view(groups, g, reload) {
  let i = Math.max(0, groups[g].items.findIndex(s => !s.seen)), anim = null;
  const d = el('<dialog class="viewer" aria-label="Story viewer"></dialog>');
  const step = dir => {
    i += dir;
    if (i >= groups[g].items.length) { g++; i = 0; } else if (i < 0) { g--; i = g >= 0 ? groups[g].items.length - 1 : 0; }
    g < 0 || g >= groups.length ? d.close() : show();
  };
  const show = () => {
    anim?.cancel();
    const group = groups[g], s = group.items[i];
    set(d, html`<div class="story-top"><div class="story-bars">${group.items.map((_, k) => html`<i><b style="${k < i ? 'transform:none' : ''}"></b></i>`)}</div><div class="user-row">${avatar(group.user, 'sm')}<b>${group.user.name}</b><span class="small">${ago(s.createdAt)}</span></div></div>
      ${s.type === 'video' ? html`<video src="${s.url}" autoplay playsinline></video>` : html`<img src="${s.url}" alt="Story by ${group.user.name}">`}
      <button class="icon-btn close" aria-label="Close">${icon('x')}</button><button class="icon-btn prev" aria-label="Previous">${icon('chevron-left')}</button><button class="icon-btn next" aria-label="Next">${icon('chevron-right')}</button>
      ${group.mine ? html`<div class="story-foot"><button class="btn btn-secondary btn-sm" data-s="viewers">${icon('eye')}Viewers</button><button class="btn btn-danger btn-sm" data-s="delete">Delete</button></div>` : ''}`);
    if (!s.seen) { s.seen = true; post(`/stories/${s.id}/view`).catch(() => {}); }
    const bar = $$('.story-bars b', d)[i], video = $('video', d);
    const run = ms => { anim = bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: ms, fill: 'forwards' }); anim.onfinish = () => step(1); };
    if (video) video.onloadedmetadata = () => run(Math.min(video.duration, 60) * 1000); else run(6000);
  };
  d.addEventListener('click', async e => {
    if (e.target.closest('.close') || e.target === d) return d.close();
    if (e.target.closest('.prev')) return step(-1);
    if (e.target.closest('.next')) return step(1);
    const act = e.target.closest('[data-s]')?.dataset.s, s = groups[g]?.items[i];
    if (act === 'viewers') { d.close(); userList('Story viewers', `/stories/${s.id}/viewers`); }
    if (act === 'delete') { d.close(); if (await confirmBox('Delete story?', 'It will disappear for everyone.', 'Delete', true)) del(`/stories/${s.id}`).then(reload).catch(fail); }
  });
  d.addEventListener('keydown', e => { if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); });
  d.addEventListener('pointerdown', e => e.target.matches('img,video') && anim?.pause());
  d.addEventListener('pointerup', () => anim?.playState === 'paused' && anim.play());
  d.addEventListener('close', () => { anim?.cancel(); d.remove(); document.body.classList.remove('locked'); reload(); });
  document.body.append(d); document.body.classList.add('locked'); d.showModal(); show();
}
function create(reload) {
  const m = modal('New story', html`<form><div class="field"><label for="sf">Photo or short video (disappears after 24 hours)</label><input class="input" id="sf" type="file" accept="image/*,video/mp4,video/webm" required></div>
    <div class="field"><label for="sa">Who can see it</label><select class="input" id="sa"><option value="followers">Followers</option><option value="public">Anyone signed in</option></select></div><div class="progress" hidden><i></i></div><button class="btn btn-primary btn-block">Share story</button></form>`);
  $('form', m.el).onsubmit = async e => {
    e.preventDefault();
    const data = new FormData(); data.append('audience', $('#sa', m.el).value); data.append('file', $('#sf', m.el).files[0]);
    const button = $('button.btn-primary', m.el); button.classList.add('loading'); button.disabled = true; $('.progress', m.el).hidden = false;
    try { await upload('/stories', data, p => $('.progress i', m.el).style.transform = `scaleX(${p})`).promise; m.close(); toast('Story shared'); reload(); }
    catch (err) { fail(err); button.classList.remove('loading'); button.disabled = false; }
  };
}
export function storyBar() {
  const node = el('<div class="card stories" aria-label="Stories"></div>');
  let groups = [];
  const load = async () => {
    try { ({ groups } = await api('/stories')); } catch { groups = []; }
    set(node, html`<button class="story" data-add><span class="ring seen">${avatar(state.me)}</span><span>+ Your story</span></button>${groups.map((g, i) => html`<button class="story" data-g="${i}"><span class="ring ${g.seen ? 'seen' : ''}">${avatar(g.user)}</span><span>${g.mine ? 'You' : g.user.username}</span></button>`)}`);
  };
  on(node, 'click', '[data-add]', () => create(load));
  on(node, 'click', '[data-g]', (e, b) => view(groups, Number(b.dataset.g), load));
  load();
  return node;
}
