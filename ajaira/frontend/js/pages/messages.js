import { html, el, set, icon, $, $$, on, ago, clock, linkify, debounce, uid, sized } from '../utils/dom.js';
import { api, post, put, del, upload } from '../api.js';
import { state, store, listen, emit } from '../state.js';
import { send } from '../socket.js';
import { avatar, badge, menu, modal, empty, skeletons, fail, toast, lightbox, emojiMenu, confirmBox, userRow } from '../components/ui.js';
import { report } from '../components/post.js';

export async function render(root, [openId]) {
  const id = Number(openId) || 0;
  set(root, html`<div class="card chat-layout ${id ? 'open' : ''}"><section class="conv-list"><header><div style="display:flex;justify-content:space-between;align-items:center"><h1 style="font-size:1.25rem">Messages</h1><button class="icon-btn" data-new aria-label="New message">${icon('square-pen')}</button></div><input class="input" type="search" placeholder="Search conversations" aria-label="Search conversations"></header><div class="conv-items">${skeletons(1)}</div></section>
    <section class="chat" aria-label="Conversation">${id ? skeletons(1) : html`<div class="empty" style="margin:auto">${icon('message-circle')}<h3>Your conversations</h3><p>Pick one, or start a new message.</p></div>`}</section></div>`);
  const items = $('.conv-items', root), chat = $('.chat', root), search = $('input[type=search]', root);
  let conversations = [], offs = [], data = null, messages = [], typingTimer, typingSent = false;

  const preview = m => !m ? 'Say hello' : m.deleted ? 'Message deleted' : (m.senderId === state.me.id ? 'You: ' : '') + (m.body || '📷 Photo');
  const drawList = () => {
    const q = search.value.toLowerCase();
    const list = conversations.filter(c => (c.user.name + c.user.username).toLowerCase().includes(q));
    set(items, list.length ? html`${list.map(c => html`<a class="conv" href="/messages/${c.id}" data-link aria-current="${c.id === id}">
      <span class="${c.presence.online ? 'online' : ''}" style="position:relative">${avatar(c.user)}</span><span class="who" style="flex:1;min-width:0"><b>${c.user.name}${c.muted ? ' 🔕' : ''}</b><span>${preview(c.last)}</span></span>
      ${c.unread ? html`<span class="badge">${c.unread}</span>` : html`<span class="muted small">${c.last ? ago(c.last.createdAt) : ''}</span>`}</a>`)}` : html`<p class="muted small" style="padding:14px">${q ? 'No matches.' : 'No conversations yet.'}</p>`);
  };
  const loadList = async () => { try { ({ conversations } = await api('/conversations')); drawList(); } catch (e) { fail(e, loadList); } };
  search.oninput = drawList;
  on(root, 'click', '[data-new]', () => {
    const m = modal('New message', html`<input class="input" type="search" placeholder="Search people" aria-label="Search people"><div data-r></div>`);
    const input = $('input', m.el);
    input.oninput = debounce(async () => {
      const { users } = await api('/search/suggest?q=' + encodeURIComponent(input.value)).catch(() => ({ users: [] }));
      set($('[data-r]', m.el), html`${users.filter(u => u.id !== state.me.id).map(u => html`<button class="user-row btn-block" data-u="${u.username}">${avatar(u)}<span class="who" style="text-align:left"><b>${u.name}</b><span>@${u.username}</span></span></button>`)}`);
    });
    on(m.body, 'click', '[data-u]', (e, b) => post('/conversations', { username: b.dataset.u }).then(r => { m.close(); window.dispatchEvent(new CustomEvent('navigate', { detail: '/messages/' + r.id })); }).catch(fail));
    input.focus();
  });
  offs.push(listen('message', m => {
    if (m.conversationId === id && data) {
      addMessage(m);
      if (m.senderId !== state.me.id) { showTyping(false); markRead(); }
    } else if (m.senderId !== state.me.id) send('delivered', { conversationId: m.conversationId, messageId: m.id });
    loadList();
  }));
  offs.push(listen('presence', p => { conversations.forEach(c => c.user.id === p.userId && (c.presence.online = p.online)); if (data?.user.id === p.userId) { data.presence.online = p.online; status(); } drawList(); }));
  offs.push(listen('message:update', m => { const i = messages.findIndex(x => x.id === m.id); if (i >= 0) { messages[i] = m; drawMessages(); } }));
  loadList();
  const done = () => { offs.forEach(f => f()); clearTimeout(typingTimer); };
  if (!id) return done;

  try { data = await api(`/conversations/${id}/messages`); }
  catch (e) { set(chat, html`<div class="empty" style="margin:auto"><h3>Conversation unavailable</h3><p>${e.message}</p></div>`); return done; }
  messages = data.messages;
  const u = data.user, draftKey = `ajaira-msg-${state.me.id}-${id}`;
  set(chat, html`<header><a class="icon-btn" href="/messages" data-link aria-label="Back">${icon('arrow-left')}</a>${avatar(u, 'sm')}<a class="who" href="/u/${u.username}" data-link style="flex:1"><b>${u.name}${badge(u)}</b><span data-status></span></a><button class="icon-btn" data-chat aria-label="Conversation options">${icon('ellipsis-vertical')}</button></header>
    <div class="chat-scroll" tabindex="0" aria-live="polite"></div><button class="icon-btn to-latest" hidden aria-label="Scroll to latest">${icon('arrow-down')}</button>
    ${data.canSend ? html`<form class="chat-form"><input type="file" accept="image/*" hidden><button type="button" class="icon-btn" data-img aria-label="Send photo">${icon('image')}</button><button type="button" class="icon-btn" data-emo aria-label="Emoji">${icon('smile')}</button><textarea class="input" rows="1" maxlength="2000" placeholder="Message…" aria-label="Message">${store.get(draftKey) || ''}</textarea><button class="btn btn-primary" aria-label="Send">${icon('send')}</button></form>` : html`<p class="muted small" style="padding:16px;text-align:center">You can’t send messages in this conversation.</p>`}`);
  const scroller = $('.chat-scroll', chat), latest = $('.to-latest', chat);
  const nearBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  const bottom = smooth => scroller.scrollTo({ top: scroller.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  function status() {
    const p = data.presence;
    $('[data-status]', chat).textContent = p.online ? 'Online' : p.lastSeen ? 'Active ' + ago(p.lastSeen) + ' ago' : '@' + u.username;
  }
  const receipt = m => m.id > 0 && m.id <= data.readId ? 'Read' : m.id > 0 && m.id <= data.deliveredId ? 'Delivered' : m.pending ? 'Sending…' : 'Sent';
  function drawMessages(newest) {
    const mine = messages.filter(m => m.senderId === state.me.id), lastMine = mine.at(-1);
    set(scroller, html`${data.more ? html`<button class="btn btn-ghost btn-sm" data-older>Load earlier messages</button>` : ''}${messages.map((m, i) => {
      const prev = messages[i - 1], next = messages[i + 1], own = m.senderId === state.me.id;
      const gap = !prev || prev.senderId !== m.senderId || new Date(m.createdAt) - new Date(prev.createdAt) > 3e5;
      const tail = !next || next.senderId !== m.senderId || new Date(next.createdAt) - new Date(m.createdAt) > 3e5;
      return html`<div class="msg ${own ? 'mine' : ''} ${gap ? 'gap' : ''} ${m.pending ? 'pending' : ''} ${newest === m.clientId ? 'new' : ''}" data-m="${m.id}">
        <div class="msg-bubble">${m.deleted ? html`<i>Message deleted</i>` : html`${m.image && html`<img src="${sized(m.image, 600)}" alt="Photo">`}${linkify(m.body)}`}</div>
        ${m.reactions?.length ? html`<span class="msg-react">${m.reactions.map(r => r.emoji)}</span>` : ''}
        ${!m.deleted && m.id > 0 ? html`<button class="icon-btn msg-more" data-mm aria-label="Message options">${icon('smile-plus')}</button>` : ''}
        ${tail ? html`<div class="msg-meta">${clock(m.createdAt)}${m === lastMine ? ' · ' + receipt(m) : ''}</div>` : ''}</div>`;
    })}<div class="typing" hidden aria-label="${u.name} is typing"><i></i><i></i><i></i></div>`);
  }
  function addMessage(m) {
    const stick = nearBottom() || m.senderId === state.me.id;
    const i = messages.findIndex(x => x.clientId === m.clientId && x.senderId === m.senderId);
    if (i >= 0) { messages[i] = m; drawMessages(); } else { messages.push(m); drawMessages(m.clientId); }
    if (stick) bottom(true); else latest.hidden = false;
  }
  const showTyping = show => { const t = $('.typing', scroller); if (!t) return; const stick = nearBottom(); t.hidden = !show; if (show && stick) bottom(); };
  const markRead = () => !document.hidden && post(`/conversations/${id}/read`).then(() => { emit('me:refresh'); loadList(); }).catch(() => {});
  drawMessages(); status(); bottom(); markRead();
  offs.push(listen('typing', t => { if (t.conversationId !== id) return; showTyping(t.typing); clearTimeout(typingTimer); if (t.typing) typingTimer = setTimeout(() => showTyping(false), 4000); }));
  offs.push(listen('receipt', r => { if (r.conversationId !== id) return; data.readId = Math.max(data.readId, r.readId || 0); data.deliveredId = Math.max(data.deliveredId, r.deliveredId || 0); const stick = nearBottom(); drawMessages(); if (stick) bottom(); }));
  // Fetch anything sent while the connection was down.
  offs.push(listen('socket:connected', async () => {
    const last = messages.filter(m => m.id > 0).at(-1)?.id || 0;
    const r = await api(`/conversations/${id}/messages?after=${last}`).catch(() => null);
    r?.messages.forEach(addMessage);
  }));
  const onVisible = () => !document.hidden && markRead();
  document.addEventListener('visibilitychange', onVisible);
  offs.push(() => document.removeEventListener('visibilitychange', onVisible));

  scroller.addEventListener('scroll', () => { if (nearBottom()) latest.hidden = true; else latest.hidden = false; }, { passive: true });
  latest.onclick = () => bottom(true);
  on(scroller, 'click', '[data-older]', async () => {
    const r = await api(`/conversations/${id}/messages?before=${messages[0].id}`).catch(fail);
    if (!r) return;
    const height = scroller.scrollHeight;
    messages = [...r.messages, ...messages]; data.more = r.more; drawMessages();
    scroller.scrollTop = scroller.scrollHeight - height;
  });
  on(scroller, 'click', '.msg-bubble img', (e, img) => lightbox([{ url: messages.find(m => m.id == img.closest('.msg').dataset.m).image, type: 'image' }]));
  on(scroller, 'click', '[data-mm]', (e, b) => {
    const m = messages.find(x => x.id == b.closest('.msg').dataset.m), own = m.senderId === state.me.id;
    const mineReact = m.reactions.find(r => r.userId === state.me.id)?.emoji;
    menu(b, [...['👍', '❤️', '😂', '😮', '😢', '🔥', '🙏'].map(em => ({ label: em + (mineReact === em ? '  (remove)' : ''), run: () => put(`/messages/${m.id}/reaction`, { emoji: mineReact === em ? null : em }).catch(fail) })),
      own ? { label: 'Delete for everyone', icon: 'trash-2', danger: true, run: async () => { if (await confirmBox('Delete message?', 'It is removed for both of you.', 'Delete', true)) del('/messages/' + m.id).catch(fail); } }
        : { label: 'Report', icon: 'flag', run: () => report('message', m.id) }]);
  });
  on(chat, 'click', '[data-chat]', (e, b) => menu(b, [
    { label: data.muted ? 'Unmute conversation' : 'Mute conversation', icon: data.muted ? 'bell' : 'bell-off', run: () => post(`/conversations/${id}/mute`, { muted: !data.muted }).then(() => { data.muted = !data.muted; toast(data.muted ? 'Muted' : 'Unmuted'); loadList(); }).catch(fail) },
    { label: 'View profile', icon: 'user', run: () => window.dispatchEvent(new CustomEvent('navigate', { detail: '/u/' + u.username })) }]));

  const form = $('.chat-form', chat);
  if (!form) return done;
  const text = $('textarea', form), file = $('input[type=file]', form);
  const stopTyping = () => { if (typingSent) { send('typing', { conversationId: id, typing: false }); typingSent = false; } };
  const idle = debounce(stopTyping, 1800);
  async function deliver(body, image) {
    const clientId = uid(), local = image && URL.createObjectURL(image);
    const temp = { id: -Date.now(), clientId, conversationId: id, senderId: state.me.id, body, image: local, createdAt: new Date(), reactions: [], pending: true };
    addMessage(temp);
    const data_ = new FormData(); data_.append('body', body); data_.append('clientId', clientId); if (image) data_.append('file', image);
    try { addMessage(await upload(`/conversations/${id}/messages`, data_, p => { if (image && p < 1) temp.pending = true; }).promise); loadList(); }
    catch (e) {
      // Keep the text so nothing is lost.
      messages = messages.filter(m => m.clientId !== clientId); drawMessages();
      toast(e.message, 'error', { label: 'Retry', run: () => deliver(body, image) });
    }
  }
  form.onsubmit = e => { e.preventDefault(); const body = text.value.trim(); if (!body) return; text.value = ''; store.set(draftKey, ''); stopTyping(); deliver(body); text.focus(); };
  text.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
  text.addEventListener('input', () => { store.set(draftKey, text.value); if (!typingSent) { send('typing', { conversationId: id, typing: true }); typingSent = true; } idle(); });
  $('[data-img]', form).onclick = () => file.click();
  $('[data-emo]', form).onclick = e => emojiMenu(e.currentTarget, text);
  file.onchange = () => { if (file.files[0]) deliver('', file.files[0]); file.value = ''; };
  if (matchMedia('(pointer:fine)').matches) text.focus();
  return () => { stopTyping(); done(); };
}
