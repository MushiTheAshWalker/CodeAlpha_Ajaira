// Runs before paint so there is no flash of the wrong theme. Also powers every dark/light button.
(() => {
  let saved;
  try { saved = localStorage.getItem('ajaira-theme'); } catch { /* storage blocked */ }
  const root = document.documentElement;
  root.dataset.theme = saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  addEventListener('click', e => {
    if (!e.target.closest('[data-theme-toggle]')) return;
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('ajaira-theme', root.dataset.theme); } catch { /* storage blocked */ }
  });
})();
