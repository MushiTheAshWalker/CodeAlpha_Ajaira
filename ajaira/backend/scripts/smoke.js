// Production smoke test: npm run smoke -- https://your-site.netlify.app
// Add SMOKE_USER and SMOKE_PASSWORD (a throwaway account) to also test login, upload, reaction and feed.
const base = (process.argv[2] || 'http://localhost:4000').replace(/\/$/, '');
let cookie = '', failed = 0;
async function call(name, url, { method = 'GET', body } = {}) {
  try {
    const form = body instanceof FormData;
    const res = await fetch(base + url, { method, headers: { 'x-ajaira': '1', origin: base, cookie, ...(body && !form && { 'content-type': 'application/json' }) }, body: body && (form ? body : JSON.stringify(body)) });
    const set = res.headers.getSetCookie().find(c => c.startsWith('ajaira_session='));
    if (set) cookie = set.split(';')[0];
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await res.text()).slice(0, 150));
    console.log('PASS', name);
    return res.headers.get('content-type')?.includes('json') ? res.json() : res.text();
  } catch (e) { failed++; console.log('FAIL', name, e.message); return null; }
}
(async () => {
  await call('health', '/api/ping');
  await call('landing page', '/');
  await call('app shell', '/login');
  await call('database read', '/api/guidelines');
  await call('public explore', '/api/search/explore');
  const { SMOKE_USER: identifier, SMOKE_PASSWORD: password } = process.env;
  if (identifier && password) {
    await call('login', '/api/auth/login', { method: 'POST', body: { identifier, password } });
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const form = new FormData(); form.append('body', 'smoke test'); form.append('visibility', 'only_me'); form.append('files', new Blob([png], { type: 'image/png' }), 's.png');
    const post = await call('image upload', '/api/posts', { method: 'POST', body: form });
    if (post) {
      await call('reaction', `/api/reactions/${post.id}`, { method: 'PUT', body: { type: 'like' } });
      await call('cleanup', `/api/posts/${post.id}`, { method: 'DELETE' });
    }
    await call('feed', '/api/feeds/following');
    await call('conversations', '/api/conversations');
    await call('socket token', '/api/auth/socket-token');
  }
  process.exit(failed ? 1 : 0);
})();
