// Copies the pinned browser libraries into frontend/assets/vendor so no CDN is needed at runtime.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '../..'), out = path.join(root, 'frontend/assets/vendor');
fs.mkdirSync(out, { recursive: true });
const files = {
  'lucide.js': 'lucide/dist/umd/lucide.min.js', 'chart.js': 'chart.js/dist/chart.umd.min.js',
  'sortable.js': 'sortablejs/Sortable.min.js', 'socket.io.js': 'socket.io/client-dist/socket.io.min.js',
  ...Object.fromEntries([400, 500, 600, 700, 800].map(w => [`figtree-${w}.woff2`, `@fontsource/figtree/files/figtree-latin-${w}-normal.woff2`]))
};
for (const [name, from] of Object.entries(files)) {
  const src = path.join(root, 'node_modules', from);
  if (!fs.existsSync(src)) throw new Error('missing ' + from);
  fs.copyFileSync(src, path.join(out, name));
}
console.log('vendor files copied');
