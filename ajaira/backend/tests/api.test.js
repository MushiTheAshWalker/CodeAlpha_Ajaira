// End-to-end API + socket tests against a real, freshly created MySQL database.
// TEST_DATABASE_URL must point at a disposable database: it is wiped on every run.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'mysql://ajaira:ajaira_dev@127.0.0.1:3306/ajaira_test';
process.env.CLOUDINARY_URL = ''; process.env.BREVO_API_KEY = '';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { execFileSync } = require('child_process');
const path = require('path');
const { randomUUID } = require('crypto');
const ioc = require('socket.io-client');
const db = require('../config/db');

let server, base;
const mails = [];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const log = console.log;

before(async () => {
  console.log = (...a) => { const s = a.join(' '); s.includes('[mail') ? mails.push(s) : log(...a); };
  const tables = await db.q('SHOW TABLES');
  const conn = await db.pool.getConnection();
  await conn.query('SET FOREIGN_KEY_CHECKS=0');
  for (const t of tables) await conn.query(`DROP TABLE \`${Object.values(t)[0]}\``);
  await conn.query('SET FOREIGN_KEY_CHECKS=1');
  conn.release();
  execFileSync('node', [path.join(__dirname, '../scripts/migrate.js')], { env: process.env });
  server = http.createServer(require('../app'));
  require('../sockets')(server);
  await new Promise(r => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => { server.closeAllConnections(); server.close(); await db.pool.end(); });

function client() {
  const c = { cookie: '' };
  c.req = async (method, url, body, headers = {}) => {
    const form = body instanceof FormData;
    const res = await fetch(base + '/api' + url, { method, headers: { 'x-ajaira': '1', cookie: c.cookie, ...(body && !form && { 'content-type': 'application/json' }), ...headers }, body: body ? (form ? body : JSON.stringify(body)) : undefined });
    const set = res.headers.getSetCookie().find(s => s.startsWith('ajaira_session='));
    if (set) c.cookie = set.split(';')[0];
    return { status: res.status, body: await res.json().catch(() => null), setCookie: set };
  };
  c.ok = async (...args) => { const r = await c.req(...args); assert.ok(r.status < 300, `${args[0]} ${args[1]} → ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
  return c;
}
const account = username => ({ name: username.toUpperCase(), username, email: username + '@test.dev', password: 'passw0rd!', confirm: 'passw0rd!', terms: 'true' });
async function signup(username) { const c = client(); await c.ok('POST', '/auth/register', account(username)); c.id = (await c.ok('GET', '/auth/me')).user.id; c.name = username; return c; }
const form = fields => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v); return f; };
const tick = () => new Promise(r => setTimeout(r, 250));

let amy, ben, cat, post;
const guest = client();

test('registration validates, hashes and sets an HTTP-only cookie', async () => {
  const bad = await guest.req('POST', '/auth/register', { ...account('zed'), confirm: 'nope', password: 'short' });
  assert.equal(bad.status, 422);
  const c = client();
  const r = await c.req('POST', '/auth/register', account('amy'));
  assert.equal(r.status, 201);
  assert.match(r.setCookie, /HttpOnly/); assert.match(r.setCookie, /SameSite=Lax/);
  assert.match((await db.one('SELECT password_hash h FROM users WHERE username="amy"')).h, /^\$2/);
  amy = c; amy.id = (await c.ok('GET', '/auth/me')).user.id;
  assert.equal((await guest.req('POST', '/auth/register', account('amy'))).status, 409);
  const dupMail = await guest.req('POST', '/auth/register', { ...account('other'), email: 'amy@test.dev' });
  assert.match(dupMail.body.error, /email/);
  assert.equal((await guest.ok('GET', '/auth/available?username=amy')).available, false);
  ben = await signup('ben'); cat = await signup('cat');
});

test('writes without the CSRF header or from a foreign origin are refused', async () => {
  const r = await fetch(base + '/api/auth/logout', { method: 'POST', headers: { cookie: amy.cookie } });
  assert.equal(r.status, 403);
  assert.equal((await amy.req('POST', '/auth/logout', null, { origin: 'https://evil.example' })).status, 403);
});

test('email verification, login, logout, password reset', async () => {
  await tick();
  const token = mails.find(m => m.includes('amy@test.dev')).match(/verify\?token=(\w+)/)[1];
  await guest.ok('POST', '/auth/verify', { token });
  assert.equal((await amy.ok('GET', '/auth/me')).user.emailVerified, true);
  assert.equal((await guest.req('POST', '/auth/verify', { token })).status, 400);
  const c = client();
  assert.equal((await c.req('POST', '/auth/login', { identifier: 'cat', password: 'wrongpass1' })).status, 401);
  await c.ok('POST', '/auth/login', { identifier: 'cat@test.dev', password: 'passw0rd!' });
  const old = c.cookie;
  await c.ok('POST', '/auth/logout');
  c.cookie = old;
  assert.equal((await c.ok('GET', '/auth/me')).user, null, 'a logged-out token must be dead');
  await guest.ok('POST', '/auth/forgot', { email: 'cat@test.dev' });
  await tick();
  const reset = mails.findLast(m => m.includes('reset?token')).match(/reset\?token=(\w+)/)[1];
  await guest.ok('POST', '/auth/reset', { token: reset, password: 'n3wpassword' });
  assert.equal((await cat.ok('GET', '/auth/me')).user, null, 'reset revokes sessions');
  await cat.ok('POST', '/auth/login', { identifier: 'cat', password: 'n3wpassword' });
});

test('expired sessions are rejected', async () => {
  const c = client();
  await c.ok('POST', '/auth/login', { identifier: 'ben', password: 'passw0rd!' });
  await db.q('UPDATE user_sessions SET expires_at=UTC_TIMESTAMP()-INTERVAL 1 MINUTE WHERE user_id=:id ORDER BY created_at DESC LIMIT 2', { id: ben.id });
  assert.equal((await c.req('GET', '/feeds/following')).status, 401);
  await ben.ok('POST', '/auth/login', { identifier: 'ben', password: 'passw0rd!' });
});

test('posts: create with images, edit, hashtags, delete, upload validation', async () => {
  const f = form({ body: 'Sunset #dhaka @ben', visibility: 'public', alts: '["a sunset",""]' });
  f.append('files', new Blob([PNG], { type: 'image/png' }), 'a.png'); f.append('files', new Blob([PNG]), 'b.png');
  post = await amy.ok('POST', '/posts', f);
  assert.equal(post.media.length, 2); assert.equal(post.media[0].alt, 'a sunset'); assert.equal(post.media[0].width, 1);
  const fake = form({ body: 'x' }); fake.append('files', new Blob(['<script>'], { type: 'image/png' }), 'x.png');
  assert.equal((await amy.req('POST', '/posts', fake)).status, 415);
  assert.equal((await amy.req('POST', '/posts', { body: '  ' })).status, 422);
  assert.equal((await ben.req('PATCH', `/posts/${post.id}`, { body: 'hijack' })).status, 404);
  assert.equal((await ben.req('DELETE', `/posts/${post.id}`)).status, 404);
  const edited = await amy.ok('PATCH', `/posts/${post.id}`, { body: 'Sunset over #dhaka @ben' });
  assert.ok(edited.editedAt);
  const tmp = await amy.ok('POST', '/posts', { body: 'temp' });
  await amy.ok('DELETE', `/posts/${tmp.id}`);
  assert.equal((await amy.req('GET', `/posts/${tmp.id}`)).status, 404);
  const notes = await ben.ok('GET', '/notifications');
  assert.ok(notes.notifications.some(n => n.type === 'mention'));
});

test('private accounts: requests, approval and no leaking by URL', async () => {
  await cat.ok('PATCH', '/profiles/me', { private: true });
  const secret = await cat.ok('POST', '/posts', { body: 'private thoughts #secret' });
  for (const c of [guest, ben]) assert.equal((await c.req('GET', `/posts/${secret.id}`)).status, 404);
  assert.equal((await ben.ok('GET', '/users/cat/posts')).posts.length, 0);
  assert.equal((await ben.req('GET', '/users/cat/followers')).status, 403);
  assert.equal((await ben.ok('GET', '/hashtags/secret')).total, 0);
  assert.equal((await ben.ok('GET', '/search?q=private')).posts.length, 0);
  assert.equal((await ben.req('PUT', `/reactions/${secret.id}`, { type: 'like' })).status, 404);
  assert.equal((await ben.ok('POST', '/follows/cat')).state, 'requested');
  await cat.ok('POST', `/follows/requests/${ben.id}`, { accept: false });
  assert.equal((await ben.req('GET', `/posts/${secret.id}`)).status, 404);
  await ben.ok('POST', '/follows/cat');
  await cat.ok('POST', `/follows/requests/${ben.id}`, { accept: true });
  assert.equal((await ben.ok('GET', `/posts/${secret.id}`)).body, secret.body);
  assert.equal((await ben.req('POST', `/reposts/${secret.id}`, {})).status, 403, 'private posts cannot be reposted');
  const only = await amy.ok('POST', '/posts', { body: 'diary', visibility: 'only_me' });
  assert.equal((await ben.req('GET', `/posts/${only.id}`)).status, 404);
  const fol = await amy.ok('POST', '/posts', { body: 'for followers', visibility: 'followers' });
  assert.equal((await ben.req('GET', `/posts/${fol.id}`)).status, 404);
});

test('follow, feeds, pagination without duplicates, reactions, bookmarks, reposts', async () => {
  assert.equal((await ben.ok('POST', '/follows/amy')).state, 'following');
  for (let i = 0; i < 14; i++) await amy.ok('POST', '/posts', { body: `page ${i} #paging` });
  const first = await ben.ok('GET', '/feeds/following');
  await amy.ok('POST', '/posts', { body: 'arrived while reading' });
  const second = await ben.ok('GET', '/feeds/following?cursor=' + first.next);
  assert.notEqual(second.next, first.next, 'cursor must move forward');
  for (const bad of ['-5', '1.5', '1e30', 'x_y']) await ben.ok('GET', '/feeds/following?cursor=' + bad);
  for (const feed of ['discover', 'trending']) {
    const a = await cat.ok('GET', '/feeds/' + feed);
    if (a.next) { const b = await cat.ok('GET', `/feeds/${feed}?cursor=${a.next}`); assert.ok(!b.posts.some(x => a.posts.some(y => y.id === x.id))); }
  }
  const ids = [...first.posts, ...second.posts].map(p => p.id);
  assert.equal(new Set(ids).size, ids.length); assert.equal(first.posts.length, 10); assert.ok(second.posts.length >= 6);

  await ben.ok('PUT', `/reactions/${post.id}`, { type: 'like' });
  const changed = await ben.ok('PUT', `/reactions/${post.id}`, { type: 'fire' });
  assert.deepEqual(changed.reactions, { fire: 1 });
  assert.equal((await ben.req('PUT', `/reactions/${post.id}`, { type: 'nope' })).status, 422);
  assert.equal((await amy.ok('GET', `/posts/${post.id}/reactions`)).users[0].type, 'fire');
  assert.deepEqual((await ben.ok('DELETE', `/reactions/${post.id}`)).reactions, {});

  await ben.ok('PUT', `/bookmarks/${post.id}`);
  const col = await ben.ok('POST', '/bookmarks/collections', { name: 'Skies' });
  await ben.ok('PUT', `/bookmarks/collections/${col.id}/${post.id}`);
  assert.equal((await ben.ok('GET', `/bookmarks?collection=${col.id}`)).posts.length, 1);
  assert.equal((await amy.req('DELETE', `/bookmarks/collections/${col.id}`)).status, 404);

  const rp = await ben.ok('POST', `/reposts/${post.id}`, { quote: 'look at this' });
  assert.equal(rp.original.id, post.id);
  assert.equal((await ben.req('POST', `/reposts/${post.id}`, {})).status, 409);
  await ben.ok('DELETE', `/reposts/${post.id}`);
  for (const feed of ['discover', 'trending']) await cat.ok('GET', '/feeds/' + feed);
  assert.ok((await cat.ok('GET', '/feeds/discover')).posts.every(p => p.visibility === 'public'));
  const explore = await guest.ok('GET', '/search/explore');
  assert.ok(explore.tags.some(t => t.tag === 'dhaka'));
  assert.ok(!explore.tags.some(t => t.tag === 'secret'));
});

test('comments, replies, comment reactions, restrict', async () => {
  const c = await ben.ok('POST', `/posts/${post.id}/comments`, { body: 'Lovely!' });
  const reply = await amy.ok('POST', `/posts/${post.id}/comments`, { body: 'Thanks', parentId: c.id });
  assert.equal(reply.parentId, c.id);
  await amy.ok('PUT', `/comments/${c.id}/reaction`, { type: 'love' });
  assert.equal((await ben.req('PATCH', `/comments/${reply.id}`, { body: 'x' })).status, 403);
  await ben.ok('PATCH', `/comments/${c.id}`, { body: 'Really lovely!' });
  assert.equal((await ben.ok('GET', `/posts/${post.id}/comments`)).comments.length, 2);
  await amy.ok('POST', '/users/ben/restrict');
  assert.equal((await ben.ok('GET', `/posts/${post.id}/comments`)).comments.length, 2);
  assert.equal((await cat.ok('GET', `/posts/${post.id}/comments`)).comments.length, 0, 'restricted comment (and its replies) hidden from others');
  await amy.ok('DELETE', '/users/ben/restrict');
});

test('polls: one vote each, results hidden until voting', async () => {
  const p = await amy.ok('POST', '/posts', { body: 'Tea or coffee?', poll: '["Tea","Coffee"]' });
  const seen = await ben.ok('GET', `/posts/${p.id}`);
  assert.equal(seen.poll.options[0].votes, null);
  const voted = await ben.ok('POST', `/posts/${p.id}/vote`, { optionId: seen.poll.options[0].id });
  assert.equal(voted.poll.options[0].votes, 1);
  assert.equal((await ben.req('POST', `/polls/${p.id}/vote`, { optionId: seen.poll.options[1].id })).status, 409);
});

test('scheduled posts stay hidden until their time', async () => {
  const r = await amy.ok('POST', '/posts', { body: 'from the future', publishAt: new Date(Date.now() + 3600e3).toISOString() });
  assert.equal((await ben.req('GET', `/posts/${r.id}`)).status, 404);
  assert.equal((await amy.ok('GET', '/posts/scheduled')).posts.length, 1);
});

test('real-time messaging: delivery, typing, receipts, reactions, persistence, authorisation', async () => {
  const connect = async c => {
    const { token } = await c.ok('GET', '/auth/socket-token');
    const s = ioc(base, { auth: { token }, transports: ['websocket'], forceNew: true });
    await new Promise((res, rej) => { s.on('connect', res); s.on('connect_error', rej); });
    return s;
  };
  const bad = ioc(base, { auth: { token: 'junk' }, transports: ['websocket'], forceNew: true });
  await new Promise(r => bad.on('connect_error', r)); bad.close();
  const bs = await connect(ben), as = await connect(amy);
  const got = [], typing = [], receipts = [];
  bs.on('message', m => got.push(m)); bs.on('typing', t => typing.push(t)); as.on('receipt', r => receipts.push(r));
  const { id } = await amy.ok('POST', '/conversations', { username: 'ben' });
  const clientId = randomUUID();
  const sent = await amy.ok('POST', `/conversations/${id}/messages`, { body: 'hi ben', clientId });
  const again = await amy.ok('POST', `/conversations/${id}/messages`, { body: 'hi ben', clientId });
  assert.equal(again.id, sent.id, 'retry must not duplicate');
  as.emit('typing', { conversationId: id, typing: true });
  await tick();
  assert.equal(got[0].body, 'hi ben'); assert.equal(typing[0].typing, true);
  await ben.ok('POST', `/conversations/${id}/read`);
  await tick();
  assert.equal(receipts.at(-1).readId, sent.id);
  await ben.ok('PUT', `/messages/${sent.id}/reaction`, { emoji: '❤️' });
  bs.close(); await tick();
  await amy.ok('POST', `/conversations/${id}/messages`, form({ body: '', clientId: randomUUID(), file: new Blob([PNG]) }));
  const history = await ben.ok('GET', `/conversations/${id}/messages`);
  assert.equal(history.messages.length, 2); assert.ok(history.messages[1].image);
  assert.equal(history.messages[0].reactions[0].emoji, '❤️');
  assert.equal((await cat.req('GET', `/conversations/${id}/messages`)).status, 404);
  assert.equal((await cat.req('DELETE', `/messages/${sent.id}`)).status, 404);
  assert.equal((await amy.ok('DELETE', `/messages/${sent.id}`)).deleted, true);
  await amy.ok('POST', '/users/ben/block');
  assert.equal((await ben.req('POST', `/conversations/${id}/messages`, { body: 'hello?', clientId: randomUUID() })).status, 403);
  assert.equal((await ben.req('GET', '/users/amy')).status, 404);
  assert.equal((await ben.req('GET', `/posts/${post.id}`)).status, 404);
  await amy.ok('DELETE', '/users/ben/block');
  as.close();
});

test('stories respect audience and record viewers', async () => {
  await ben.ok('POST', '/follows/amy');
  await amy.ok('POST', '/stories', form({ file: new Blob([PNG]) }));
  const { groups } = await ben.ok('GET', '/stories');
  const sid = groups[0].items[0].id;
  assert.equal((await cat.req('POST', `/stories/${sid}/view`)).status, 404);
  await ben.ok('POST', `/stories/${sid}/view`);
  assert.equal((await amy.ok('GET', `/stories/${sid}/viewers`)).users.length, 1);
  assert.equal((await ben.req('GET', `/stories/${sid}/viewers`)).status, 404);
});

test('administration: roles, reports, moderation, suspension, audit', async () => {
  const mod = await signup('mod'), boss = await signup('boss');
  assert.equal((await mod.req('GET', '/admin/dashboard')).status, 403);
  execFileSync('node', [path.join(__dirname, '../scripts/create-admin.js'), 'boss'], { env: process.env });
  await boss.ok('PUT', '/admin/admins', { username: 'mod', role: 'moderator' });
  await ben.ok('POST', '/reports', { targetType: 'post', targetId: post.id, reason: 'spam' });
  const { reports } = await mod.ok('GET', '/admin/reports');
  assert.equal(reports.length, 1);
  assert.equal((await mod.req('GET', '/admin/audit')).status, 403);
  await mod.ok('POST', `/admin/reports/${reports[0].id}`, { decision: 'remove', reason: 'spam link' });
  assert.equal((await amy.req('GET', `/posts/${post.id}`)).status, 404);
  await mod.ok('POST', `/admin/users/${cat.id}/sanction`, { action: 'suspend', reason: 'test', days: 3 });
  assert.equal((await cat.ok('GET', '/auth/me')).user, null);
  assert.equal((await cat.req('POST', '/auth/login', { identifier: 'cat', password: 'n3wpassword' })).status, 403);
  await mod.ok('POST', `/admin/users/${cat.id}/sanction`, { action: 'restore', reason: 'appeal accepted' });
  await cat.ok('POST', '/auth/login', { identifier: 'cat', password: 'n3wpassword' });
  assert.equal((await mod.req('POST', `/admin/users/${boss.id}/sanction`, { action: 'ban', reason: 'coup' })).status, 403);
  assert.ok((await boss.ok('GET', '/admin/audit')).logs.length >= 3);
  assert.equal((await boss.ok('GET', '/admin/dashboard')).totals.accounts, 5);
  // content moderation and account deletion
  const { posts } = await mod.ok('GET', '/admin/posts');
  const target = posts.find(p => !p.removedAt);
  await mod.ok('POST', `/admin/posts/${target.id}`, { action: 'remove', reason: 'off topic' });
  await mod.ok('POST', `/admin/posts/${target.id}`, { action: 'restore', reason: 'mistake' });
  assert.equal((await mod.req('POST', `/admin/users/${ben.id}/delete`, { reason: 'not allowed' })).status, 403);
  assert.equal((await boss.req('POST', `/admin/users/${mod.id}/delete`, { reason: 'still an admin' })).status, 403);
  const spare = await signup('spare');
  await boss.ok('POST', `/admin/users/${spare.id}/delete`, { reason: 'test account' });
  assert.equal((await spare.ok('GET', '/auth/me')).user, null);
});

test('data export, deactivate, reactivate, delete', async () => {
  assert.equal((await cat.ok('GET', '/settings/export')).account.username, 'cat');
  assert.equal((await cat.req('POST', '/settings/delete', { password: 'wrong' })).status, 403);
  await cat.ok('POST', '/settings/deactivate', { password: 'n3wpassword' });
  assert.equal((await amy.req('GET', '/users/cat')).status, 404);
  await cat.ok('POST', '/auth/login', { identifier: 'cat', password: 'n3wpassword' });
  await cat.ok('POST', '/settings/delete', { password: 'n3wpassword' });
  assert.equal((await db.one('SELECT COUNT(*) n FROM users WHERE username="cat"')).n, 0);
  assert.equal((await amy.ok('GET', '/settings/insights')).followers.length, 1);
});
