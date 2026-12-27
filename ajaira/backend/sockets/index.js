const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const cookie = require('cookie');
const db = require('../config/db');
const env = require('../config/env');
const rt = require('../services/realtime');
const { COOKIE, resolveSession } = require('../middleware/auth');
const { canSeePost } = require('../services/posts');
const { member } = require('../controllers/messages');

async function announce(userId, online) {
  const pref = await db.one('SELECT show_online FROM user_profiles WHERE user_id=:userId', { userId });
  if (!pref?.show_online) return;
  const rows = await db.q('SELECT o.user_id id FROM conversation_members m JOIN conversation_members o ON o.conversation_id=m.conversation_id AND o.user_id<>m.user_id WHERE m.user_id=:userId AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id=m.user_id AND b.target_id=o.user_id) OR (b.user_id=o.user_id AND b.target_id=m.user_id))', { userId });
  rows.forEach(r => rt.emitTo(r.id, 'presence', { userId, online }));
}
module.exports = server => {
  const io = new Server(server, { cors: { origin: env.appUrl, credentials: true }, maxHttpBufferSize: 1e5 });
  rt.attach(io);
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token || cookie.parse(socket.handshake.headers.cookie || '')[COOKIE];
      const user = await resolveSession(token);
      if (!user) return next(new Error('unauthorized'));
      socket.userId = user.id;
      next();
    } catch (e) { next(e); }
  });
  io.on('connection', async socket => {
    const me = socket.userId;
    let budget = 60;
    const refill = setInterval(() => { budget = 60; }, 10000);
    socket.join('user:' + me);
    // Every handler is rate-limited and re-checks authorisation; errors are contained.
    const on = (event, fn) => socket.on(event, async data => { if (budget-- <= 0) return; try { await fn(data || {}); } catch (e) { if (!e.status) console.error(e); } });
    on('post:watch', async ({ ids }) => {
      for (const id of (Array.isArray(ids) ? ids : []).slice(0, 30)) if (Number.isInteger(id) && socket.rooms.size < 200 && await canSeePost(id, me)) socket.join('post:' + id);
    });
    on('typing', async ({ conversationId, typing }) => {
      const m = await member(Number(conversationId), me);
      if (!(await db.one('SELECT 1 FROM blocks WHERE (user_id=:me AND target_id=:o) OR (user_id=:o AND target_id=:me)', { me, o: m.other }))) rt.emitTo(m.other, 'typing', { conversationId: Number(conversationId), typing: !!typing });
    });
    on('delivered', async ({ conversationId, messageId }) => {
      const m = await member(Number(conversationId), me);
      await db.q(`UPDATE conversation_members SET last_delivered_id=GREATEST(last_delivered_id, LEAST(:id, (SELECT COALESCE(MAX(id),0) FROM messages WHERE conversation_id=:c))) WHERE conversation_id=:c AND user_id=:me`, { id: Number(messageId) || 0, c: Number(conversationId), me });
      rt.emitTo(m.other, 'receipt', { conversationId: Number(conversationId), deliveredId: Number(messageId) });
    });
    socket.on('disconnect', async () => {
      clearInterval(refill);
      if (rt.isOnline(me)) return;
      await db.q('UPDATE users SET last_seen_at=UTC_TIMESTAMP() WHERE id=:me', { me }).catch(console.error);
      announce(me, false).catch(console.error);
    });
    announce(me, true).catch(console.error);
  });
  return io;
};
