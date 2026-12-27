// Explore, search, hashtag, single post and bookmarks.
import { html, el, set, icon, $, on, debounce, plural } from '../utils/dom.js';
import { api, del, patch, post } from '../api.js';
import { state } from '../state.js';
import { appendPosts, toggleComments } from '../components/post.js';
import { postList } from './home.js';
import { avatar, userRow, empty, errorState, skeletons, fail, promptBox, confirmBox, toast } from '../components/ui.js';
import { followButton } from './profile.js';

const tagPanel = tags => tags.length ? html`<section class="card panel"><h2>Trending topics</h2>${tags.map(t => html`<a class="tag-row" href="/tag/${t.tag}" data-link><span>#${t.tag}</span><span class="muted small">${plural(t.uses, 'post')}</span></a>`)}</section>` : '';

export async function explore(root) {
  set(root, html`<div class="page-head"><h1>Explore</h1></div>
    <form role="search" style="margin-bottom:14px"><input class="input" type="search" name="q" placeholder="Search people, posts and #hashtags" aria-label="Search" autocomplete="off" maxlength="80"></form><div data-out></div>`);
  const out = $('[data-out]', root), input = $('input', root);
  let request = 0;
  const show = async () => {
    const q = input.value.trim(), n = ++request;
    if (!q) return browse(n);
    try {
      const { users, tags } = await api('/search/suggest?q=' + encodeURIComponent(q));
      if (n !== request) return;
      set(out, html`<div class="card panel"><button class="tag-row" data-run>Search posts for “${q}”</button>${users.map(u => userRow(u))}${tags.map(t => html`<a class="tag-row" href="/tag/${t.tag}" data-link>#${t.tag}<span class="muted small">${t.uses}</span></a>`)}</div>`);
    } catch (e) { fail(e); }
  };
  const run = async term => {
    const q = term.trim(), n = ++request;
    if (!q) return browse(n);
    input.value = q;
    history.replaceState(history.state, '', '/explore?q=' + encodeURIComponent(q));
    set(out, skeletons(2));
    try {
      const { users, posts } = await api('/search?q=' + encodeURIComponent(q));
      if (n !== request) return;
      set(out, html`${users.length ? html`<section class="card panel"><h2>People</h2>${users.map(u => userRow(u))}</section>` : ''}<div data-posts></div>${!users.length && !posts.length ? empty('search-x', 'No results', 'Try a different word or a #hashtag.') : ''}`);
      appendPosts($('[data-posts]', out), posts);
    } catch (e) { errorState(out, e, () => run(q)); }
  };
  async function browse(n) {
    set(out, skeletons(2));
    try {
      const [data, recent] = await Promise.all([api('/search/explore'), state.me ? api('/search/history') : { terms: [] }]);
      if (n !== request) return;
      set(out, html`${recent.terms.length ? html`<div class="chips" style="margin-bottom:14px">${recent.terms.map(t => html`<button class="chip" data-term="${t}">${t}</button>`)}<button class="chip muted" data-clear>Clear history</button></div>` : ''}
        ${tagPanel(data.tags)}
        ${data.creators.length ? html`<section class="card panel"><h2>New creators</h2>${data.creators.map(u => userRow(u, state.me ? followButton(u) : ''))}</section>` : ''}
        ${data.posts.length ? html`<h2 style="margin:18px 4px 10px;font-size:1.1rem">Popular posts</h2>` : empty('sparkles', 'It is quiet here', 'Public posts will appear as people share them.')}<div data-posts></div>
        ${state.me ? '' : html`<p class="muted small" style="text-align:center">You are seeing public content only. <a href="/register" data-link><b>Join AJAIRA</b></a> for your own feed.</p>`}`);
      appendPosts($('[data-posts]', out), data.posts);
    } catch (e) { errorState(out, e, () => browse(++request)); }
  }
  input.addEventListener('input', debounce(show));
  $('form', root).onsubmit = e => { e.preventDefault(); run(input.value); };
  on(out, 'click', '[data-run]', () => run(input.value));
  on(out, 'click', '[data-term]', (e, b) => run(b.dataset.term));
  on(out, 'click', '[data-clear]', () => del('/search/history').then(() => browse(++request)).catch(fail));
  const q = new URLSearchParams(location.search).get('q');
  if (q) run(q); else browse(request);
}

export async function tag(root, [name]) {
  set(root, html`<div class="page-head"><h1>#${name}</h1><span class="muted small" data-total></span></div><div class="chips" data-related style="margin-bottom:12px"></div>`);
  const list = postList(root, () => '/hashtags/' + encodeURIComponent(name), () => empty('hash', 'No posts yet', 'Be the first to use this hashtag.'), (data, first) => {
    if (!first) return;
    $('[data-total]', root).textContent = plural(data.total, 'post');
    set($('[data-related]', root), html`${data.related.map(t => html`<a class="chip" href="/tag/${t.tag}" data-link>#${t.tag}</a>`)}`);
  });
  return list.stop;
}

export async function single(root, [id]) {
  set(root, html`<div class="page-head"><button class="icon-btn" data-back aria-label="Back">${icon('arrow-left')}</button><h1>Post</h1></div><div data-out>${skeletons(1)}</div>`);
  $('[data-back]', root).onclick = () => history.length > 1 ? history.back() : location.assign('/home');
  try {
    const p = await api('/posts/' + encodeURIComponent(id));
    const out = $('[data-out]', root);
    set(out, '');
    appendPosts(out, [p]);
    toggleComments($('.post', out), true);
  } catch (e) { set($('[data-out]', root), empty('lock', 'Post unavailable', e.message)); }
}

export async function bookmarks(root) {
  let current = 0;
  set(root, html`<div class="page-head"><h1>Bookmarks</h1><button class="btn btn-secondary btn-sm" data-new>New collection</button></div><p class="muted small" style="margin:-8px 0 12px">Only you can see what you save.</p><div class="chips" data-cols style="margin-bottom:12px"></div>`);
  const list = postList(root, () => '/bookmarks' + (current ? '?collection=' + current : ''), () => empty('bookmark', 'Nothing saved', 'Tap Save on a post to keep it here.'));
  let collections = [];
  const draw = async () => {
    try { ({ collections } = await api('/bookmarks/collections')); } catch (e) { return fail(e); }
    set($('[data-cols]', root), html`<button class="chip" data-col="0" aria-pressed="${!current}">All saved</button>${collections.map(c => html`<button class="chip" data-col="${c.id}" aria-pressed="${current === c.id}">${c.name} · ${c.count}</button>`)}${current ? html`<button class="chip" data-rename>Rename</button><button class="chip" data-delete>Delete collection</button>` : ''}`);
  };
  on(root, 'click', '[data-col]', (e, b) => { current = Number(b.dataset.col); draw(); list.reload(); });
  on(root, 'click', '[data-new]', async () => { const name = await promptBox('New collection', { label: 'Name', max: 60 }); if (name) post('/bookmarks/collections', { name }).then(() => { toast('Collection created'); draw(); }).catch(fail); });
  on(root, 'click', '[data-rename]', async () => { const c = collections.find(x => x.id === current); const name = await promptBox('Rename collection', { label: 'Name', value: c.name, max: 60 }); if (name) patch('/bookmarks/collections/' + current, { name }).then(draw).catch(fail); });
  on(root, 'click', '[data-delete]', async () => { if (await confirmBox('Delete collection?', 'Your saved posts stay in All saved.', 'Delete', true)) del('/bookmarks/collections/' + current).then(() => { current = 0; draw(); list.reload(); }).catch(fail); });
  draw();
  return list.stop;
}
