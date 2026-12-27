require('dotenv').config({ quiet: true, path: require('path').join(__dirname, '../../.env') });
const prod = process.env.NODE_ENV === 'production';
const env = {
  prod,
  port: Number(process.env.PORT) || 4000,
  appUrl: (process.env.APP_URL || 'http://localhost:4000').replace(/\/$/, ''),
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  db: process.env.DATABASE_URL || 'mysql://ajaira:ajaira_dev@127.0.0.1:3306/ajaira',
  cloudinaryUrl: process.env.CLOUDINARY_URL || '',
  brevoKey: process.env.BREVO_API_KEY || '',
  mailFrom: process.env.MAIL_FROM || '',
  requireVerification: process.env.REQUIRE_EMAIL_VERIFICATION === 'true',
  trustProxy: Number(process.env.TRUST_PROXY || (prod ? 1 : 0))
};
if (prod) {
  const missing = ['JWT_SECRET', 'DATABASE_URL', 'APP_URL', 'CLOUDINARY_URL', 'BREVO_API_KEY', 'MAIL_FROM'].filter(k => !process.env[k]);
  if (missing.length) throw new Error('Missing required environment variables: ' + missing.join(', '));
  if (env.jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
}
module.exports = env;

// MySQL 8 auth: key retrieval is allowed only for local or private-network hosts.
let host;
try { host = new URL(env.db).hostname; }
catch { console.error('\nDATABASE_URL in the .env file is not a valid address. Delete the .env file and run: npm run setup\n'); process.exit(1); }
env.dbOptions = { allowPublicKeyRetrieval: /^(localhost|127\.0\.0\.1)$|\.railway\.internal$/.test(host) || process.env.DB_ALLOW_KEY_RETRIEVAL === 'true' };
if (process.env.DB_SSL === 'true') env.dbOptions.ssl = { rejectUnauthorized: process.env.DB_SSL_INSECURE !== 'true' };
