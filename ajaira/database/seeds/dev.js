// DEVELOPMENT ONLY sample accounts on the reserved .test domain, plus a local super admin.
const bcrypt = require('bcryptjs');
const env = require('../../backend/config/env');
const db = require('../../backend/config/db');
const { saveHashtags } = require('../../backend/services/text');
(async () => {
  if (env.prod) throw new Error('Refusing to seed a production database.');
  const hash = await bcrypt.hash('Demo1234!', 12);
  const people = [['nusrat', 'Nusrat', 'Chasing morning light 📷', 'photography,travel'], ['rafi', 'Rafi', 'Street food and stories.', 'food,travel'], ['tania', 'Tania', 'Books, rain, cha.', 'books,nature']];
  const ids = [];
  // Earlier versions named these accounts demo_…: rename them in place.
  for (const [u, name] of people) {
    const old = await db.one('SELECT id FROM users WHERE username=:old AND email=:e', { old: 'demo_' + u, e: `demo_${u}@example.test` });
    if (!old || await db.one('SELECT id FROM users WHERE username=:u', { u })) continue;
    await db.q('UPDATE users SET username=:u, email=:e WHERE id=:id', { u, e: u + '@example.test', id: old.id });
    await db.q('UPDATE user_profiles SET display_name=:name WHERE user_id=:id', { name, id: old.id });
  }
  for (const [u, name, bio, interests] of people) {
    let row = await db.one('SELECT id FROM users WHERE username=:u', { u });
    if (!row) {
      const r = await db.q('INSERT INTO users (username,email,password_hash,email_verified_at) VALUES (:u,:e,:hash,UTC_TIMESTAMP())', { u, e: u + '@example.test', hash });
      await db.q('INSERT INTO user_profiles (user_id,display_name,bio,interests,onboarded) VALUES (:id,:name,:bio,:interests,1)', { id: r.insertId, name, bio, interests });
      row = { id: r.insertId };
      const posts = { nusrat: ['First light over the river. Some mornings are worth waking up for. #goldenhour', 'Which lens do you reach for first? #photography'], rafi: ['Found the best fuchka cart near the lake. No, I will not share the location. (Okay, ask me.) #streetfood', 'Rainy day khichuri appreciation post. #food'], tania: ['Three chapters in and I already do not want it to end. #weekendreads'] }[u];
      for (const body of posts) { const p = await db.q('INSERT INTO posts (user_id,body) VALUES (:id,:body)', { id: row.id, body }); await saveHashtags(db, p.insertId, body); }
    }
    ids.push(row.id);
  }
  for (const a of ids) for (const b of ids) if (a !== b) await db.q('INSERT IGNORE INTO follows (follower_id,followee_id) VALUES (:a,:b)', { a, b });
  // Local super admin. Only ever created on your own computer (this file refuses production).
  if (!await db.one('SELECT id FROM users WHERE username=:u', { u: 'superadmin' })) {
    const r = await db.q('INSERT INTO users (username,email,password_hash,email_verified_at) VALUES (:u,:e,:h,UTC_TIMESTAMP())', { u: 'superadmin', e: 'superadmin@example.test', h: await bcrypt.hash('Admin1234!', 12) });
    await db.q("INSERT INTO user_profiles (user_id,display_name,bio,onboarded) VALUES (:id,'Super Admin','Looks after AJAIRA.',1)", { id: r.insertId });
    await db.q("INSERT INTO admin_roles (user_id,role) VALUES (:id,'super_admin')", { id: r.insertId });
  }
  console.log('Accounts ready: nusrat, rafi, tania (password Demo1234!)');
  console.log('Super admin:    superadmin (password Admin1234!)  ->  /admin');
})().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => db.pool.end());
