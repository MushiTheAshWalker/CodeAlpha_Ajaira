import { SOCKET_URL } from './config.js';
import { api } from './api.js';
import { emit, state } from './state.js';

let socket = null;
const watched = new Set();
export function connect() {
  if (socket || !state.me || !window.io) return;
  socket = window.io(SOCKET_URL || undefined, { auth: cb => api('/auth/socket-token').then(cb).catch(() => cb({})) });
  for (const name of ['notification', 'message', 'message:update', 'typing', 'receipt', 'presence', 'post:reactions']) socket.on(name, data => emit(name, data));
  // After a reconnect: rejoin post rooms and let open pages fetch what they missed.
  socket.on('connect', () => { if (watched.size) socket.emit('post:watch', { ids: [...watched].slice(-30) }); emit('socket:connected'); });
}
export const disconnect = () => { socket?.disconnect(); socket = null; watched.clear(); };
export const send = (event, data) => socket?.connected && socket.emit(event, data);
export function watchPosts(ids) { ids.forEach(i => watched.add(i)); send('post:watch', { ids }); }
