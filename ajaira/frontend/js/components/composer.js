import { html, el, set, icon, $, $$, on } from '../utils/dom.js';
import { upload } from '../api.js';
import { state, store, emit } from '../state.js';
import { toast, avatar, emojiMenu } from './ui.js';

const MAX = 2000;
export function composer({ autofocus = false, onDone } = {}) {
  const draftKey = 'ajaira-draft-' + state.me.id;
  const node = el(html`<form class="card composer" aria-label="Create post">
    <div class="composer-row">${avatar(state.me)}<textarea name="body" maxlength="${MAX}" placeholder="What's on your mind, ${state.me.name.split(' ')[0]}?" aria-label="Post text" rows="1"></textarea></div>
    <div class="previews" hidden></div>
    <div class="extra poll-fields" hidden>${[1, 2, 3, 4].map(i => html`<input class="input" maxlength="80" placeholder="Option ${i}${i > 2 ? ' (optional)' : ''}" aria-label="Poll option ${i}">`)}
      <label class="small">Poll length <select class="input" name="pollHours"><option value="1">1 hour</option><option value="24" selected>1 day</option><option value="72">3 days</option><option value="168">7 days</option></select></label></div>
    <label class="extra schedule-field small" hidden>Publish at <input class="input" type="datetime-local" name="publishAt"></label>
    <div class="progress" hidden><i></i></div>
    <div class="composer-tools"><input type="file" name="files" accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm" multiple hidden>
      <button type="button" class="icon-btn" data-t="files" aria-label="Add photos or video">${icon('image-plus')}</button>
      <button type="button" class="icon-btn" data-t="emoji" aria-label="Add emoji">${icon('smile')}</button>
      <button type="button" class="icon-btn" data-t="poll" aria-label="Add poll">${icon('chart-no-axes-column')}</button>
      <button type="button" class="icon-btn" data-t="schedule" aria-label="Schedule">${icon('calendar-clock')}</button>
      <span class="counter" aria-live="polite"></span>
      <select name="visibility" aria-label="Who can see this"><option value="public">🌍 Public</option><option value="followers">👥 Followers</option><option value="only_me">🔒 Only me</option></select>
      <button type="button" class="btn btn-ghost btn-sm" data-t="cancel" hidden>Cancel upload</button>
      <button class="btn btn-primary btn-sm" data-submit disabled>Post</button></div></form>`);
  const text = node.body, input = node.files, previews = $('.previews', node), submit = $('[data-submit]', node), bar = $('.progress', node);
  let files = [], job = null;
  const options = () => $$('.poll-fields input', node).map(i => i.value.trim()).filter(Boolean);
  const update = () => {
    text.style.height = 'auto'; text.style.height = Math.min(text.scrollHeight, 320) + 'px';
    $('.counter', node).textContent = text.value.length > MAX * 0.8 ? `${MAX - text.value.length} left` : '';
    submit.disabled = !!job || !(text.value.trim() || files.length || options().length >= 2);
    store.set(draftKey, text.value);
  };
  const renderPreviews = () => {
    previews.hidden = !files.length;
    set(previews, html`${files.map((f, i) => html`<div class="preview" data-i="${i}">${f.file.type.startsWith('video') ? html`<video src="${f.url}" muted></video>` : html`<img src="${f.url}" alt="">`}<button type="button" class="icon-btn" data-remove="${i}" aria-label="Remove">${icon('x')}</button><input placeholder="Describe for screen readers" maxlength="300" value="${f.alt}" aria-label="Alt text"></div>`)}`);
    update();
  };
  const add = list => {
    for (const file of list) {
      if (!/^(image\/(jpeg|png|gif|webp)|video\/(mp4|webm))$/.test(file.type)) { toast(`${file.name}: unsupported file type`, 'error'); continue; }
      if (file.size > (file.type.startsWith('video') ? 30 : 8) * 1048576) { toast(`${file.name} is too large`, 'error'); continue; }
      if (files.length >= 4) { toast('Up to 4 files per post', 'warning'); break; }
      files.push({ file, url: URL.createObjectURL(file), alt: '' });
    }
    renderPreviews();
  };
  text.value = store.get(draftKey) || '';
  node.addEventListener('input', e => { const p = e.target.closest('.preview'); if (p) files[p.dataset.i].alt = e.target.value; update(); });
  input.onchange = () => { add(input.files); input.value = ''; };
  on(node, 'click', '[data-remove]', (e, b) => { URL.revokeObjectURL(files[b.dataset.remove].url); files.splice(b.dataset.remove, 1); renderPreviews(); });
  on(node, 'click', '[data-t]', (e, b) => {
    const t = b.dataset.t;
    if (t === 'files') input.click();
    if (t === 'emoji') emojiMenu(b, text);
    if (t === 'poll') { const f = $('.poll-fields', node); f.hidden = !f.hidden; if (f.hidden) $$('input', f).forEach(i => i.value = ''); update(); }
    if (t === 'schedule') { const f = $('.schedule-field', node); f.hidden = !f.hidden; if (f.hidden) node.publishAt.value = ''; }
    if (t === 'cancel') job?.cancel();
  });
  if (window.Sortable) window.Sortable.create(previews, { animation: 180, filter: 'input,button', preventOnFilter: false, onEnd: e => { files.splice(e.newIndex, 0, ...files.splice(e.oldIndex, 1)); renderPreviews(); } });
  for (const type of ['dragover', 'dragleave', 'drop']) node.addEventListener(type, e => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault(); node.classList.toggle('drag', type === 'dragover');
    if (type === 'drop') add(e.dataTransfer.files);
  });
  node.onsubmit = async e => {
    e.preventDefault();
    if (job) return;
    const data = new FormData();
    data.append('body', text.value); data.append('visibility', node.visibility.value);
    const opts = options();
    if (opts.length) { data.append('poll', JSON.stringify(opts)); data.append('pollHours', node.pollHours.value); }
    if (node.publishAt.value) data.append('publishAt', new Date(node.publishAt.value).toISOString());
    data.append('alts', JSON.stringify(files.map(f => f.alt)));
    files.forEach(f => data.append('files', f.file));
    bar.hidden = false;
    $('[data-t=cancel]', node).hidden = !files.length;
    job = upload('/posts', data, p => $('i', bar).style.transform = `scaleX(${p})`);
    submit.classList.add('loading'); submit.disabled = true;
    try {
      const result = await job.promise;
      files.forEach(f => URL.revokeObjectURL(f.url)); files = [];
      node.reset(); $$('.poll-fields,.schedule-field', node).forEach(x => x.hidden = true); renderPreviews(); store.set(draftKey, '');
      toast(result.scheduled ? 'Post scheduled' : 'Your post is live');
      if (!result.scheduled) emit('post:created', result);
      onDone?.();
    } catch (err) {
      // The text and files stay in place, so Retry loses nothing.
      toast(err.message, err.status === -1 ? 'info' : 'error', err.status !== -1 && { label: 'Retry', run: () => node.requestSubmit() });
    } finally { job = null; bar.hidden = true; $('i', bar).style.transform = 'scaleX(0)'; $('[data-t=cancel]', node).hidden = true; submit.classList.remove('loading'); update(); }
  };
  setTimeout(() => { update(); if (autofocus) text.focus(); });
  return node;
}
