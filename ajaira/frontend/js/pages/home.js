import { html, el, set, $, on } from '../utils/dom.js';
import { api } from '../api.js';
import { state, store, listen } from '../state.js';
import { appendPosts, postCard } from '../components/post.js';
import { composer } from '../components/composer.js';
import { storyBar } from '../components/stories.js';
import { skeletons, empty, errorState, infinite, fail } from '../components/ui.js';

// Generic cursor-paginated post list used by feeds, bookmarks and hashtags.
export function postList(container, url, emptyState, onPage) {
  const list = el('<div></div>'), more = el('<div aria-hidden="true"></div>');
  container.append(list, more);
  let cursor = null, loading = false, done = false, seen = new Set(), stop = () => {}, generation = 0;
  async function load() {
    if (loading || done) return;
    loading = true;
    const gen = generation, first = !cursor;
    if (first) set(list, skeletons()); else set(more, skeletons(1));
    try {
      const data = await api(url() + (cursor ? (url().includes('?') ? '&' : '?') + 'cursor=' + encodeURIComponent(cursor) : ''));
      if (gen !== generation) return;
      if (first) set(list, '');
      set(more, '');
      appendPosts(list, data.posts, seen);
      done = !data.next || data.next === cursor; cursor = data.next;
      onPage?.(data, first);
      if (first && !data.posts.length) set(list, emptyState());
    } catch (e) {
      if (gen !== generation) return;
      if (first) errorState(list, e, load); else { set(more, ''); fail(e, load); }
      done = !first; loading = false;
      return;
    }
    loading = false;
    // Re-arm: if the sentinel is still in view the observer must fire again.
    stop(); if (!done) stop = infinite(more, load);
  }
  load();
  return { list, seen, reload() { generation++; cursor = null; loading = false; done = false; seen = new Set(); this.seen = seen; stop(); set(more, ''); return load(); }, stop: () => stop() };
}

export async function render(root) {
  let tab = store.get('ajaira-feed') || 'following';
  const tabs = [['following', 'Following'], ['discover', 'Discover'], ['trending', 'Trending']];
  const hour = new Date().getHours(), greeting = hour < 5 ? 'Still up' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  set(root, html`<section class="greet"><div><h1>${greeting}, ${state.me.name.split(' ')[0]} 👋</h1><p>What will you share today?</p></div><div class="greet-actions"><button class="btn" data-compose>✍️ New post</button><a class="btn" href="/explore" data-link>🧭 Explore</a></div></section><div class="tabs" role="tablist">${tabs.map(([k, l]) => html`<button class="tab" role="tab" data-tab="${k}" aria-selected="${k === tab}">${l}</button>`)}</div><p class="muted small" data-hint style="margin:-8px 4px 12px"></p>`);
  const hints = { following: 'People you follow, newest first.', discover: 'Public posts picked from your interests and activity.', trending: 'Last 7 days: reactions, comments and reposts, weighted toward recent posts.' };
  const hint = () => $('[data-hint]', root).textContent = hints[tab];
  hint();
  const pill = el('<button class="btn btn-primary btn-sm new-posts" hidden>New posts</button>');
  root.append(storyBar(), composer(), pill);
  const feed = postList(root, () => '/feeds/' + tab, () => tab === 'following'
    ? empty('users', 'Your feed is waiting', 'Follow people to see their posts here, or write your first one.', html`<a class="btn btn-primary" href="/explore" data-link>Find people</a>`)
    : empty('compass', 'Nothing here yet', 'As people post publicly, it will show up here.'));
  on(root, 'click', '[data-tab]', (e, b) => {
    tab = b.dataset.tab; store.set('ajaira-feed', tab);
    root.querySelectorAll('[data-tab]').forEach(t => t.setAttribute('aria-selected', t === b));
    pill.hidden = true; hint(); feed.reload();
  });
  pill.onclick = () => { pill.hidden = true; feed.reload(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  // Never shift what someone is reading: offer new posts instead of inserting them.
  const poll = setInterval(async () => {
    if (tab !== 'following' || document.hidden || !root.isConnected) return;
    try { const { posts } = await api('/feeds/following'); pill.hidden = !posts.some(p => !feed.seen.has(p.id) && p.author.id !== state.me.id); } catch { /* try again next time */ }
  }, 45000);
  const off = listen('post:created', p => {
    feed.list.querySelector('.empty')?.remove(); feed.seen.add(p.id);
    const node = postCard(p); node.classList.add('enter'); feed.list.prepend(node);
  });
  return () => { clearInterval(poll); off(); feed.stop(); };
}
