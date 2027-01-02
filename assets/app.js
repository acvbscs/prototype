(() => {
const $ = id => document.getElementById(id);
const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem('bscs:' + k)); localStorage.setItem('bscs:' + k, JSON.stringify(v)); } catch { return null; } };
const phone = () => matchMedia('(max-width:900px)').matches;
let data, view = store('view') || 'list', favs = store('favs') || [], selected = new Set(), shown = [];

// Build elements with text only, so file names can never run as code.
function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter(Boolean));
  return node;
}
function icon(folder, shape) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(s.namespaceURI, 'path');
  p.setAttribute('d', shape || (folder ? 'M3 6h6l2 2h10v11H3z' : 'M6 3h8l4 4v14H6zM14 3v4h4'));
  s.append(p); return s;
}
const size = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
const date = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// One gentle fade-and-rise, used for anything that changes on screen.
const fade = node => {
  if (node && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    node.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 84, easing: 'ease-out' });
};
const toast = t => { $('toast').textContent = t; $('toast').hidden = false; setTimeout(() => $('toast').hidden = true, 2500); };

// Every folder and file becomes an item with its own address (#s/4/course/file).
const fileItem = (f, base, where) => ({ ...f, id: base + '/' + encodeURIComponent(f.name), where, info: `${size(f.size)}, ${date(f.added)}` });
const count = n => `${n} ${n === 1 ? 'item' : 'items'}`;
const node = (c, base, where) => ({ name: c.title, id: base + c.folder, folder: true, where, files: c.files,
  info: (c.code ? c.code + ', ' : '') + count(c.files.length + (c.folders || []).length),
  subs: (c.folders || []).map(s => node(s, base + c.folder + '/', c.title)) });
const semester = n => (data.semesters[n] || []).map(c => node(c, `s/${n}/`, 'Semester ' + n));
const archive = () => data.archive.map(c => node(c, 'archive/', 'Archive'));
const deep = d => [d, ...d.subs.flatMap(deep)];
const folders = () => [1,2,3,4,5,6,7,8].flatMap(semester).concat(archive()).flatMap(deep);
const everything = () => folders().flatMap(d => [d, ...d.files.map(f => fileItem(f, d.id, d.name))]);

const openItem = it => { location.hash = it.id; };
async function copy(it) {
  const url = location.href.split('#')[0] + '#' + it.id;
  try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { prompt('Copy this link', url); }
}
// Short movements drawn by the browser; skipped when the device asks for less motion.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const enter = (node, from = { opacity: 0, transform: 'translateY(10px)' }) => {
  if (!calm.matches) node.animate([from, { opacity: 1, transform: 'none' }], { duration: 84, easing: 'ease-out' });
};
let shownPage = null;
function info(it, box) {
  if (box.dataset.id !== it.id) { box.dataset.id = it.id; enter(box, { opacity: .3 }); }
  if (box.dataset.id !== it.id) { if (box.dataset.id) fade(box); box.dataset.id = it.id; }
  box.replaceChildren(el('div', { className: 'thumb' }, icon(it.folder)), el('h3', {}, ...fileLabel(it.name, it.folder, !it.folder && it.title)),
    el('p', { className: 'muted', textContent: `${it.info}. ${it.where}` }),
    el('button', { className: 'solid', textContent: it.folder ? 'Open folder' : 'Open preview', onclick: () => openItem(it) }),
    it.folder ? '' : el('a', { className: 'link', textContent: '▸ Download', href: it.path, download: it.name }));
}
function details(it) {
  if ($('panel') && !phone()) return info(it, $('panel'));
  const box = $('details');
  info(it, box);
  box.append(el('button', { className: 'link', textContent: 'Close', onclick: () => box.hidden = true }));
  box.hidden = false;
}
function menu(it, button) {
  const m = $('menu');
  if (!m.hidden && m.opener === button) { m.hidden = true; return; } // same ⋮ again closes it
  m.opener = button;
  const add = (label, fn) => m.append(el('button', { textContent: label, onclick: () => { m.hidden = true; fn(); } }));
  m.replaceChildren();
  add('Open', () => openItem(it));
  if (!it.folder) m.append(el('a', { textContent: 'Download', href: it.path, download: it.name, onclick: () => m.hidden = true }));
  add(selected.has(it.id) ? 'Unselect' : 'Select', () => { selected.has(it.id) ? selected.delete(it.id) : (selected.add(it.id), fresh = it.id); render(); });
  add('Details', () => details(it));
  add('Copy link', () => copy(it));
  if (navigator.share) add('Share', () => navigator.share({ title: (!it.folder && it.title) || it.name, url: location.href.split('#')[0] + '#' + it.id }).catch(() => {}));
  add(favs.includes(it.id) ? 'Remove from favorites' : 'Add to favorites', () => {
    favs = favs.includes(it.id) ? favs.filter(x => x !== it.id) : [...favs, it.id]; store('favs', favs); render();
  });
  for (const [text, run] of window.Manage?.items(it) || []) add(text, run);
  m.hidden = false;
  const r = button.getBoundingClientRect();
  m.style.left = Math.max(8, r.right - m.offsetWidth) + 'px';
  m.style.top = Math.max(8, Math.min(r.bottom, innerHeight - m.offsetHeight - 8)) + 'px';
}
/* From Uiverse.io by PriyanshuGupta28 - https://uiverse.io/PriyanshuGupta28/quick-wolverine-69
   MIT License, Copyright (c) PriyanshuGupta28 (Priyanshu Gupta) */
function checkbox(label, checked, onchange) {
  const input = Object.assign(document.createElement('input'), { type: 'checkbox', checked, ariaLabel: label });
  input.onchange = () => onchange(input.checked);
  const mark = document.createElement('span');
  mark.className = 'checkbox';
  const box = document.createElement('label');
  box.className = 'check';
  box.append(input, mark);
  return box;
}
// Tick or untick without redrawing the list, so the animation plays.
let fresh = null;
function selectBox(it) {
  const box = checkbox('Select ' + it.name, selected.has(it.id) && it.id !== fresh, on => {
    on ? selected.add(it.id) : selected.delete(it.id);
    box.parentNode.classList.toggle('sel', on);
    const count = $('count');
    if (count) count.textContent = `${selected.size} selected. ZIP download comes in the next phase. `;
    if (!selected.size) setTimeout(() => { if (!selected.size) render(); }, 160);
  });
  if (it.id === fresh) requestAnimationFrame(() => requestAnimationFrame(() => { box.firstChild.checked = true; fresh = null; }));
  return box;
}
// Opening a file or folder: a wave from the point of the tap, the icon reacts, then the page arrives.
let opening = false, arriving = false;
function pressOpen(it, e) {
  if (opening) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return openItem(it);
  opening = true;
  const button = e.currentTarget, item = button.parentNode, box = item.getBoundingClientRect();
  const x = (e.clientX || box.left + box.width / 2) - box.left, y = (e.clientY || box.top + box.height / 2) - box.top;
  const radius = Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y));
  const wave = document.createElement('span');
  wave.className = 'wave';
  Object.assign(wave.style, { left: x - radius + 'px', top: y - radius + 'px', width: radius * 2 + 'px', height: radius * 2 + 'px' });
  item.append(wave);
  wave.animate([{ transform: 'scale(0)', opacity: .22 }, { transform: 'scale(1)', opacity: .08 }], { duration: 180, easing: 'ease-out', fill: 'forwards' });
  const mark = button.querySelector('svg');
  if (it.folder) mark.firstChild.setAttribute('d', 'M3 19V5h6l2 2h8v4M3 19l3-8h16l-3 8z');
  mark.animate([{ transform: 'none' }, { transform: it.folder ? 'scale(1.25)' : 'translateY(-4px) scale(1.15)' }], { duration: 130, easing: 'ease-out', fill: 'forwards' });
  setTimeout(() => { opening = false; arriving = true; openItem(it); }, 130);
}
// After opening, the contents slide in one after another.
function arrive() {
  document.querySelectorAll('#main .row, #main .card, #main .stage').forEach((node, i) => node.animate(
    [{ opacity: 0, transform: node.classList.contains('stage') ? 'scale(.96)' : 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
    { duration: 150, delay: Math.min(i, 8) * 22, easing: 'ease-out', fill: 'backwards' }));
}
function list(items, empty, as = view) {
  if (!items.length) return el('p', { className: 'muted empty', textContent: empty });
  return el('div', { className: as === 'grid' ? 'grid' : '' }, ...items.map(it =>
    el('div', { className: (as === 'grid' ? 'card' : 'row') + (selected.has(it.id) ? ' sel' : ''), onmouseenter: () => $('panel') && info(it, $('panel')), onfocusin: () => $('panel') && info(it, $('panel')) },
      selected.size ? selectBox(it) : null,
      el('button', { className: 'open', onclick: e => pressOpen(it, e) }, icon(it.folder),
        el('span', {}, ...fileLabel(it.name, it.folder, !it.folder && it.title), el('small', { textContent: it.info }))),
      el('button', { className: 'more', textContent: '⋮', ariaLabel: 'Menu for ' + it.name,
        onclick: e => { e.stopPropagation(); menu(it, e.currentTarget); } }))));
}
const toggle = () => el('div', { className: 'views' }, ...['list', 'grid'].map(v => el('button', { className: view === v ? 'on' : '', title: v + ' view', ariaLabel: v + ' view', onclick: () => { view = v; store('view', v); render(); document.querySelectorAll('#main .grid, #main .row').forEach(n => fade(n)); } },
  icon(false, v === 'list' ? 'M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1' : 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'))));
const picked = () => selected.size ? el('p', {}, el('span', { id: 'count', textContent: `${selected.size} selected. ZIP download comes in the next phase. ` }), el('button', { className: 'link', textContent: 'Clear', onclick: () => { selected.clear(); render(); } })) : '';
// A file's name is shown without its extension; the type gets its own label.
const fileLabel = (name, isFolder, title) => {
  const dot = isFolder ? -1 : name.lastIndexOf('.');
  const shown = title || (dot > 0 ? name.slice(0, dot) : name);
  return dot > 0 ? [shown, el('em', { className: 'ftype', textContent: name.slice(dot + 1).toUpperCase() })] : [shown];
};
window.fileLabel = fileLabel;
const head = (title, sub, side) => el('div', { className: 'head' }, el('div', {}, el('h1', {}, ...[title].flat()), el('p', { className: 'muted', textContent: sub })), side);
const show = (...nodes) => {
  $('main').replaceChildren(...nodes.filter(Boolean));
  const t = $('main').querySelector('.tabs .on');
  if (t) t.parentNode.scrollLeft = t.offsetLeft - t.parentNode.offsetLeft - 20;
  window.Manage?.decorate();
};
const page = (title, sub, ...body) => show(head(title, sub, toggle()), picked(), ...body);
const tabs = on => el('div', { className: 'tabs' }, ...[1,2,3,4,5,6,7,8].map(n => el('a', { textContent: 'Semester ' + n, href: '#s/' + n, className: String(n) === String(on) ? 'on' : '' })));
// One illustration at a time: the next one on every visit, or when it is clicked.
const ART = ['Processor chip', 'Laptop with code', 'Terminal', 'Binary tree', 'Computer network', 'Databases', 'Git branches', 'Neural network', 'Stack and linked list', 'Cloud files', 'Information security', 'Logic circuit'];
let art = ((Number(store('art') ?? -1) || 0) + 1) % ART.length;
if (store('art') === null) art = 0;
store('art', art);
function picture() {
  const img = el('img', { src: `assets/art/${art + 1}.svg?v=2`, alt: ART[art] });
  let changed = false;
  img.onload = () => { if (changed) fade(img); };
  return el('button', { className: 'art', title: 'Show the next illustration', onclick: () => {
    changed = true; art = (art + 1) % ART.length; store('art', art); img.src = `assets/art/${art + 1}.svg?v=2`; img.alt = ART[art];
    img.onload = () => enter(img, { opacity: 0, transform: 'scale(.96)' });
  } }, img);
}
function home(now) {
  const recent = folders().flatMap(d => d.files.map(f => fileItem(f, d.id, d.name))).sort((a, b) => b.added.localeCompare(a.added)).slice(0, 5).map(f => ({ ...f, info: `${f.where}, ${date(f.added)}` }));
  const tile = (href, title, sub, shape) => el('a', { className: 'tile', href }, icon(true, shape), el('div', {}, el('b', { textContent: title }), el('small', { textContent: sub })));
  show(
    el('section', { className: 'hero' }, el('div', {}, el('h1', { textContent: 'All your lecture files, in one place.' }),
      el('p', { className: 'muted', textContent: 'Lecture notes and slides for every course, open day and night.' }),
      el('div', { className: 'actions' }, el('a', { className: 'solid', href: '#s/' + now, textContent: 'Open Semester ' + now }), el('a', { className: 'link', href: '#semesters', textContent: '▸ All semesters' }))),
      picture()),
    el('div', { className: 'tiles' }, tile('#s/' + now, 'Semester ' + now, 'Current semester'),
      tile('#semesters', 'All semesters', 'Semesters 1 to 8', 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'),
      tile('#archive', 'Archive', 'Roadmap and schedule', 'M3 4h18v5H3zM5 9v11h14V9M9 13h6'),
      tile('#favorites', 'Favorites', 'Saved on this device', 'M12 4l2.5 5 5.5.8-4 3.9 1 5.5-5-2.7-5 2.7 1-5.5-4-3.9 5.5-.8z')),
    head(`Semester ${now} courses`, 'Open a course to see its lectures.', toggle()), picked(), list(semester(now), 'No courses yet.'),
    el('h2', { textContent: 'Recently uploaded' }), list(recent, 'No uploads yet.', 'list'));
}
// Every word must match the file name, course name, course code or semester, in any order.
function results(q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return show(head('Search', 'Type a file name, course or course code, for example “linear pdf”.'));
  const all = folders().flatMap(d => [{ ...d, hay: [d.name, d.info, d.where] },
    ...d.files.map(f => ({ ...fileItem(f, d.id, d.name), info: `${d.name}, ${size(f.size)}`, hay: [f.name, f.title, d.name, d.info, d.where] }))]);
  const found = all.filter(i => words.every(w => i.hay.join(' ').toLowerCase().includes(w)));
  page('Search results', found.length === 1 ? '1 result' : `${found.length} results`, list(found.slice(0, 60), 'Nothing matches. Check the spelling or try the course code.'),
    found.length > 60 ? el('p', { className: 'muted', textContent: 'Showing the first 60. Add another word to narrow the list.' }) : null);
}
function render() {
  if (!data) return;
  $('menu').hidden = true;
  const hash = location.hash.slice(1), inSearch = hash.split('/')[0] === 'search';
  let q = '';
  try { q = inSearch ? decodeURIComponent(hash.split('/')[1] || '') : ''; } catch { q = ''; }
  const searching = q.trim() !== '';
  // Until something is typed, the page you were on stays on screen.
  const route = inSearch && !searching ? (history.state?.base || '') : hash, parts = route.split('/');
  if (inSearch && $('search').value !== q) $('search').value = q;
  showBar(searchOpen || inSearch);
  const key = (searching ? 'search' : route) + '|' + view;
  if (key !== shownPage) { shownPage = key; if (arriving) { arriving = false; queueMicrotask(arrive); } else enter($('main')); }
  const section = searching ? '' : !route ? 'home' : route === 'favorites' || route === 'archive' ? route : parts[0] === 'archive' ? 'archive' : 'semesters';
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.on === section && route !== 'master'));
  if (searching) results(q);
  else if (route === 'master') show(...(window.Manage?.lead(render) || []));
  else if (!route) home(CONFIG.currentSemester);
  else if (route === 'favorites') page('Favorites', 'Saved on this device', list(everything().filter(i => favs.includes(i.id)), 'No favorites yet. Use the ⋮ menu to add one.'));
  else if (route === 'archive') page('Archive', 'Common files', list(archive(), 'The archive is empty.'));
  else if (route === 'semesters') page('Semesters', `Semester ${CONFIG.currentSemester} is current`, list([1,2,3,4,5,6,7,8].map(n => ({ name: 'Semester ' + n, id: 's/' + n, folder: true, info: semester(n).length + ' courses', where: 'Semesters' })), ''));
  else if (parts[0] === 's' && parts.length === 2) show(tabs(parts[1]), head('Semester ' + parts[1], 'Courses', toggle()), picked(), list(semester(parts[1]), 'No courses in this semester.'));
  else {
    const all = folders(), dir = all.find(d => d.id === route) || all.find(d => d.id === parts.slice(0, -1).join('/'));
    if (!dir) return show(head('Not found', 'This link no longer works. Choose a section from the menu.'));
    const files = dir.files.map(f => fileItem(f, dir.id, dir.name));
    const file = dir.id !== route && files.find(f => f.id === route);
    if (dir.id !== route && !file) return show(head('Not found', 'This file was moved or removed.'));
    if (file) show(head(fileLabel(file.name, false, file.title), `${dir.name}, ${size(file.size)}`, el('div', { className: 'actions' }, el('a', { className: 'link', href: '#' + dir.id, textContent: '◂ Back' }), el('a', { className: 'solid', href: file.path, download: file.name, textContent: 'Download' }))),
      el('div', { className: 'stage', textContent: 'Previews are added in the next phase. You can download this file now.' }));
    else {
      const shownItems = [...dir.subs, ...files];
      const panel = shownItems.length ? el('div', { id: 'panel', className: 'panel' }) : null;
      show(parts[0] === 's' && tabs(parts[1]), head(dir.name, `${dir.info}, ${dir.where}`, toggle()), picked(),
        el('div', { className: 'split' }, el('div', {}, list(shownItems, 'No files yet.')), panel));
      if (panel) info(shownItems[0], panel);
    }
  }
}

const openNav = v => { $('nav').classList.toggle('open', v); $('burger').setAttribute('aria-expanded', v); };
// Laptop account menu. On phones the same entries are part of the ☰ menu.
const openAccount = v => { $('account').classList.toggle('open', v); $('accountbtn').setAttribute('aria-expanded', v); };
$('accountbtn').onclick = () => openAccount(!$('account').classList.contains('open'));
addEventListener('click', e => { if (!e.target.closest('#accountbtn, .themebtn')) openAccount(false); });
addEventListener('keydown', e => { if (e.key === 'Escape') openAccount(false); });
$('burger').onclick = () => openNav(!$('nav').classList.contains('open'));
// Search has its own address (#search/words), so Back returns to the results and then to the page before.
const touch = () => matchMedia('(pointer: coarse)').matches;
let searchOpen = false, closing = false, savedY = 0;
function showBar(on) {
  $('searchbar').hidden = !on;
  $('findm').setAttribute('aria-expanded', on);
  document.querySelector('header').classList.toggle('searching', on);
  document.querySelector('header').classList.toggle('typing', on && $('search').value.trim() !== '');
}
// Opening search changes only the header. Typing then puts results at #search/words, so Back works.
function openSearch() {
  openNav(false);
  if (!searchOpen && !location.hash.startsWith('#search')) savedY = scrollY; // remember the place on screen
  searchOpen = true;
  showBar(true);
  $('search').focus({ preventScroll: true }); // during the tap, or phones will not show the keyboard
}
function closeSearch() {
  searchOpen = false;
  $('search').value = '';
  if (!location.hash.startsWith('#search')) return showBar(false);
  closing = true;
  if (history.state && 'base' in history.state) history.back(); else location.hash = '';
}
$('find').onclick = $('findm').onclick = openSearch;
$('cancel').onclick = closeSearch;
// On phones the search icon both opens and closes the bar.
$('findm').onclick = () => searchOpen ? closeSearch() : openSearch();
// Tapping or clicking anywhere else closes search. Links, files and their menus keep working.
addEventListener('click', e => {
  const on = s => e.target.closest(s);
  if (!searchOpen || on('header, #menu, #details, a, .open, .more')) return;
  if ($('search').value.trim() && on('.row, .card, .views')) return;
  closeSearch();
});
$('search').oninput = () => {
  const value = $('search').value, url = '#search/' + encodeURIComponent(value);
  if (location.hash.startsWith('#search')) history.replaceState(history.state, '', url);
  else if (value) history.pushState({ base: location.hash.slice(1) }, '', url);
  else return;
  const before = $('main').querySelector('h1')?.textContent;
  render();
  if ($('main').querySelector('h1')?.textContent !== before) fade($('main'));
  scrollTo(0, value.trim() ? 0 : savedY);
};
document.querySelector('.brand').addEventListener('click', () => { searchOpen = false; showBar(false); });
addEventListener('hashchange', () => {
  if (closing) { closing = false; render(); fade($('main')); return scrollTo(0, savedY); }
  searchOpen = location.hash.startsWith('#search'); // also true when Back returns to results
  $('details').hidden = true; openNav(false); render(); fade($('main')); scrollTo(0, 0);
});
// The file menu closes on a press anywhere else (this also works on iPhones), and when the page moves.
const closeMenu = () => { $('menu').hidden = true; };
addEventListener('pointerdown', e => { if (!e.target.closest('#menu, .more')) closeMenu(); });
addEventListener('scroll', e => { if (e.target !== $('menu')) closeMenu(); }, { passive: true, capture: true });
addEventListener('resize', closeMenu);
// Tapping outside the header, or pressing Esc, closes the phone menu.
addEventListener('click', e => { if (!e.target.closest('header')) openNav(false); });
addEventListener('keydown', e => { if (e.key === 'Escape') openNav(false); });
addEventListener('keydown', e => {
  const box = $('search'), rows = [...document.querySelectorAll('#main .open')], at = rows.indexOf(document.activeElement);
  const searching = searchOpen || location.hash.startsWith('#search');
  if ((e.key === '/' && document.activeElement !== box) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); openSearch(); box.select(); }
  else if (e.key === 'Escape') {
    const popup = !$('menu').hidden || !$('details').hidden;
    $('menu').hidden = $('details').hidden = true;
    if (!popup && searching) closeSearch();
  } else if (searching && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows.length) {
    e.preventDefault();
    const next = e.key === 'ArrowDown' ? at + 1 : at - 1;
    (next < 0 ? box : rows[Math.min(next, rows.length - 1)]).focus();
  } else if (e.key === 'Enter' && document.activeElement === box) {
    if (touch()) box.blur(); // hide the on-screen keyboard to show the results
    else if (rows[0]) rows[0].click();
  }
});
// A click or tap anywhere else closes search. Results, their menus and the view switch still work.
addEventListener('click', e => {
  if (!searchOpen) return;
  let keep = '#searchbar, #find, #findm, #menu, #details, #toast, .brand, .row, .card, .views';
  if (location.hash.startsWith('#search')) keep += ', #burger, #nav';
  if (!e.composedPath().some(n => n.matches?.(keep))) closeSearch();
});
$('main').onclick = () => {}; // lets iPhones register taps on empty space
window.Site = { selected, refresh: () => render(), setData: index => { data = normalize(index); selected.clear(); render(); } };
fetch(CONFIG.data, { cache: 'no-cache' })
  .then(r => { if (!r.ok) throw r; return r.json(); })
  .then(j => { data ||= normalize(j); render(); })
  .catch(() => $('main').textContent = 'Files could not be loaded. Check your connection, then reload the page.');
})();
