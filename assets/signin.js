// Admin sign-in as a panel on the current page. The token is sent only to api.github.com.
(() => {
const $ = id => document.getElementById(id);
const dialog = $('signin'), form = dialog.querySelector('form'), token = $('token'), error = $('signin-error');
const saved = () => { try { return sessionStorage.getItem('bscs:token') || localStorage.getItem('bscs:token'); } catch { return null; } };
const open = () => { $('nav').classList.remove('open'); form.reset(); error.textContent = '';
  try { error.textContent = sessionStorage.getItem('bscs:signin-error') || ''; sessionStorage.removeItem('bscs:signin-error'); } catch {} dialog.showModal(); token.focus(); };

$('adminlink').addEventListener('click', e => {
  e.preventDefault();
  if (window.Manage.active || saved()) return window.Manage.signOut();
  open();
});
form.onsubmit = async e => {
  e.preventDefault();
  const value = token.value.trim(), button = form.querySelector('[type=submit]');
  button.disabled = true; error.textContent = 'Checking…';
  try {
    const r = await fetch(`https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo || 'prototype'}`, { cache: 'no-store', headers: { Authorization: 'Bearer ' + value } });
    if (!r.ok) throw new Error(r.status === 401 ? 'The token is wrong or has expired.' : 'GitHub did not accept this token. Check its repository and permissions.');
    const repo = await r.json();
    if (!repo.permissions || !repo.permissions.push) throw new Error('This token cannot change files.');
    ($('remember').checked ? localStorage : sessionStorage).setItem('bscs:token', value);
    dialog.close();
    window.Manage.start();
  } catch (err) {
    error.textContent = err instanceof TypeError ? 'Could not reach GitHub. Check your connection.' : err.message;
  }
  button.disabled = false;
};
form.querySelector('.remember > span').onclick = () => $('remember').click();
$('signin-cancel').onclick = () => dialog.close();
dialog.onclick = e => { if (e.target === dialog) dialog.close(); }; // a click on the dimmed page
dialog.onkeydown = e => e.stopPropagation(); // typing here never triggers the search shortcuts
dialog.onclose = () => { token.value = ''; };
// The admin page sends signed-out visitors here.
if (location.hash === '#signin') { history.replaceState(null, '', location.pathname); open(); }
})();
