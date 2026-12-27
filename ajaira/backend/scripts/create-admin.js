// Usage: npm run create-admin -- <username> [super_admin|moderator|support]
// Promotes an account that already registered. There is no public way to become an administrator.
const db = require('../config/db');
(async () => {
  const [username, role = 'super_admin'] = process.argv.slice(2);
  const user = username && await db.one('SELECT id FROM users WHERE username=:username', { username });
  if (!user) throw new Error('Register that account first, then run: npm run create-admin -- <username>');
  await db.q('INSERT INTO admin_roles (user_id,role) VALUES (:id,:role) ON DUPLICATE KEY UPDATE role=:role', { id: user.id, role });
  console.log(`@${username} is now ${role}`);
})().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => db.pool.end());
