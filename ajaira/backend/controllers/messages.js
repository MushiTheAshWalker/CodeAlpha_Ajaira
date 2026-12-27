const db = require('../config/db');
const media = require('../services/media');
const rt = require('../services/realtime');
const { fail } = require('../services/errors');
const U = require('../services/users');

// Membership is checked on every conversation route and socket event.
async function member(conversationId, me) {
  const row = await db.one(`SELECT cm.*, o.user_id other, o.last_read_id otherRead, o.last_delivered_id otherDelivered, o.muted otherMuted
    FROM conversation_members cm JOIN conversation_members o ON o.conversation_id=cm.conversation_id AND o.user_id<>cm.user_id
    WHERE cm.conversation_id=:c AND cm.user_id=:me`, { c: conversationId, me });
  if (!row) fail(404, 'Conversation not found.');
  return row;
}
async function canMessage(me, other) {
  const t = await db.one("SELECT pr.message_permission p FROM users u JOIN user_profiles pr ON pr.user_id=u.id WHERE u.id=:other AND u.status='active'", { other });
  if (!t || await U.isBlocked(me, other)) return false;
  if (await db.one('SELECT 1 FROM restrictions WHERE user_id=:other AND target_id=:me', { other, me })) return false;
  // Someone who already wrote to you can always be answered.
  if (await db.one('SELECT 1 FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.dm_key=:k AND m.sender_id=:other LIMIT 1', { k: key(me, other), other })) return true;
  return t.p === 'everyone' || (t.p === 'following' && await U.isFollowing(other, me));
}
const key = (a, b) => [a, b].sort((x, y) => x - y).join(':');

async function shape(rows, me) {
  if (!rows.length) return [];
  const ids = rows.map(r => r.id);
  const [att, reacts] = await Promise.all([
    db.q('SELECT message_id,url FROM message_attachments WHERE message_id IN (:ids)', { ids }),
    db.q('SELECT message_id,user_id,emoji FROM message_reactions WHERE message_id IN (:ids)', { ids })]);
  return rows.map(r => ({ id: r.id, conversationId: r.conversation_id, senderId: r.sender_id, clientId: r.client_id, createdAt: r.created_at, deleted: !!r.deleted_at,
    body: r.deleted_at ? '' : r.body, image: r.deleted_at ? null : att.find(a => a.message_id === r.id)?.url || null,
    reactions: reacts.filter(x => x.message_id === r.id).map(x => ({ userId: x.user_id, emoji: x.emoji })) }));
}
exports.open = async (req, res) => {
  const other = await U.findByUsername(req.body.username, req.me);
  if (other.id === req.me) fail(400, 'You cannot message yourself.');
  const existing = await db.one('SELECT id FROM conversations WHERE dm_key=:k', { k: key(req.me, other.id) });
  if (existing) return res.json({ id: existing.id });
  if (!(await canMessage(req.me, other.id))) fail(403, 'This person is not accepting messages from you.');
  const id = await db.tx(async t => {
    const r = await t.q('INSERT INTO conversations (dm_key) VALUES (:k) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)', { k: key(req.me, other.id) });
    await t.q('INSERT IGNORE INTO conversation_members (conversation_id,user_id) VALUES (:c,:a),(:c,:b)', { c: r.insertId, a: req.me, b: other.id });
    return r.insertId;
  });
  res.status(201).json({ id });
};
exports.list = async (req, res) => {
  const rows = await db.q(`SELECT c.id, c.updated_at, cm.muted, o.user_id other,
      (SELECT COUNT(*) FROM messages m WHERE m.conversation_id=c.id AND m.sender_id<>:me AND m.id>cm.last_read_id AND m.deleted_at IS NULL) unread,
      (SELECT id FROM messages m WHERE m.conversation_id=c.id ORDER BY id DESC LIMIT 1) lastId
    FROM conversation_members cm JOIN conversations c ON c.id=cm.conversation_id
    JOIN conversation_members o ON o.conversation_id=c.id AND o.user_id<>:me JOIN users u ON u.id=o.user_id AND u.status='active'
    WHERE cm.user_id=:me AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id=:me AND b.target_id=o.user_id) OR (b.user_id=o.user_id AND b.target_id=:me))
    ORDER BY c.updated_at DESC, c.id DESC LIMIT 100`, { me: req.me });
  const users = await U.cards(rows.map(r => r.other));
  const lasts = rows.some(r => r.lastId) ? await db.q('SELECT * FROM messages WHERE id IN (:ids)', { ids: rows.map(r => r.lastId).filter(Boolean) }) : [];
  const shaped = await shape(lasts, req.me);
  res.json({ conversations: await Promise.all(rows.map(async r => ({ id: r.id, user: users.get(r.other), unread: r.unread, muted: !!r.muted, updatedAt: r.updated_at,
    last: shaped.find(m => m.id === r.lastId) || null, presence: await U.presence(r.other) }))) });
};
exports.history = async (req, res) => {
  const m = await member(req.params.id, req.me);
  const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER, after = Number(req.query.after) || 0;
  const rows = await db.q('SELECT * FROM messages WHERE conversation_id=:c AND id<:before AND id>:after ORDER BY id DESC LIMIT 30', { c: req.params.id, before, after });
  const other = (await U.cards([m.other])).get(m.other);
  res.json({ messages: (await shape(rows, req.me)).reverse(), more: rows.length === 30, user: other, muted: !!m.muted,
    readId: m.otherRead, deliveredId: m.otherDelivered, canSend: await canMessage(req.me, m.other), presence: await U.presence(m.other) });
};
exports.send = async (req, res) => {
  const c = req.params.id, m = await member(c, req.me), body = (req.body.body || '').trim(), clientId = req.body.clientId;
  if (!body && !req.file) fail(422, 'Write a message first.');
  if (!(await canMessage(req.me, m.other))) fail(403, 'You cannot send messages in this conversation.');
  const dup = await db.one('SELECT * FROM messages WHERE sender_id=:me AND client_id=:clientId', { me: req.me, clientId });
  if (dup) return res.json((await shape([dup], req.me))[0]); // safe retry
  const saved = req.file ? await media.store(req.file) : null;
  const id = await db.tx(async t => {
    const r = await t.q('INSERT INTO messages (conversation_id,sender_id,body,client_id) VALUES (:c,:me,:body,:clientId)', { c, me: req.me, body, clientId });
    if (saved) await t.q('INSERT INTO message_attachments (message_id,url,public_id) VALUES (:id,:url,:publicId)', { id: r.insertId, ...saved });
    await t.q('UPDATE conversations SET updated_at=UTC_TIMESTAMP() WHERE id=:c', { c });
    await t.q('UPDATE conversation_members SET last_read_id=:id, last_delivered_id=:id WHERE conversation_id=:c AND user_id=:me', { id: r.insertId, c, me: req.me });
    return r.insertId;
  });
  const [message] = await shape(await db.q('SELECT * FROM messages WHERE id=:id', { id }), req.me);
  const sender = (await U.cards([req.me])).get(req.me);
  rt.emitTo(m.other, 'message', { ...message, sender, muted: !!m.otherMuted });
  rt.emitTo(req.me, 'message', { ...message, sender });
  res.status(201).json(message);
};
exports.read = async (req, res) => {
  const m = await member(req.params.id, req.me);
  const last = (await db.one('SELECT CAST(COALESCE(MAX(id),0) AS UNSIGNED) id FROM messages WHERE conversation_id=:c', { c: req.params.id })).id;
  await db.q('UPDATE conversation_members SET last_read_id=:last, last_delivered_id=:last WHERE conversation_id=:c AND user_id=:me', { last, c: req.params.id, me: req.me });
  rt.emitTo(m.other, 'receipt', { conversationId: Number(req.params.id), readId: last, deliveredId: last });
  res.json({ ok: true });
};
exports.mute = async (req, res) => {
  await member(req.params.id, req.me);
  await db.q('UPDATE conversation_members SET muted=:m WHERE conversation_id=:c AND user_id=:me', { m: !!req.body.muted, c: req.params.id, me: req.me });
  res.json({ ok: true });
};
async function message(id, me) {
  const row = await db.one('SELECT * FROM messages WHERE id=:id', { id });
  if (!row) fail(404, 'Message not found.');
  return { row, m: await member(row.conversation_id, me) };
}
async function broadcast(id, me, other) {
  const [msg] = await shape(await db.q('SELECT * FROM messages WHERE id=:id', { id }), me);
  rt.emitTo(me, 'message:update', msg); rt.emitTo(other, 'message:update', msg);
  return msg;
}
exports.remove = async (req, res) => {
  const { row, m } = await message(req.params.id, req.me);
  if (row.sender_id !== req.me) fail(403, 'You can only delete your own messages.');
  const files = await db.q('SELECT public_id FROM message_attachments WHERE message_id=:id', { id: row.id });
  await db.q("UPDATE messages SET deleted_at=UTC_TIMESTAMP() WHERE id=:id", { id: row.id });
  const reported = await db.one("SELECT 1 FROM reports WHERE target_type='message' AND target_id=:id", { id: row.id });
  if (!reported) { await db.q('DELETE FROM message_attachments WHERE message_id=:id', { id: row.id }); media.remove(files.map(f => f.public_id)); }
  res.json(await broadcast(row.id, req.me, m.other));
};
exports.react = async (req, res) => {
  const { row, m } = await message(req.params.id, req.me);
  if (row.deleted_at || await U.isBlocked(req.me, m.other)) fail(403, 'You cannot react to that message.');
  const p = { id: row.id, me: req.me, emoji: req.body.emoji };
  if (p.emoji) await db.q('INSERT INTO message_reactions (message_id,user_id,emoji) VALUES (:id,:me,:emoji) ON DUPLICATE KEY UPDATE emoji=:emoji', p);
  else await db.q('DELETE FROM message_reactions WHERE message_id=:id AND user_id=:me', p);
  res.json(await broadcast(row.id, req.me, m.other));
};
exports.member = member;
