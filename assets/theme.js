// Dark is the default. The visitor's choice is remembered on their own device.
(() => {
  const root = document.documentElement;
  const apply = theme => {
    root.dataset.theme = theme;
    const label = theme === 'light' ? 'Dark theme' : 'Light theme';
    for (const b of document.querySelectorAll('.themebtn')) { b.title = b.ariaLabel = 'Switch to ' + label.toLowerCase(); b.querySelector('span').textContent = label; }
  };
  let saved = 'dark';
  try { saved = localStorage.getItem('bscs:theme') || 'dark'; } catch {}
  apply(saved); // before the page is drawn, so it never flashes the wrong colours
  addEventListener('DOMContentLoaded', () => {
    apply(saved);
    for (const b of document.querySelectorAll('.themebtn')) b.onclick = () => {
      saved = saved === 'light' ? 'dark' : 'light';
      apply(saved);
      try { localStorage.setItem('bscs:theme', saved); } catch {}
    };
  });
})();
