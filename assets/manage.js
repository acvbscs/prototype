// Admin actions. The token stays in this browser and is sent only to api.github.com.
(() => {
const $ = id => document.getElementById(id);
const REPO = `https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo || 'prototype'}`;
const INDEX = 'sandbox/index.json', LIMIT = 50 * 1024 * 1024;
const read = s => { try { return s.getItem('bscs:token'); } catch { return null; } };
let token = read(sessionStorage) || read(localStorage), data, where = `s/${CONFIG.currentSemester}`, picked = new Set(), busy = false;

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(Boolean)); return n; };
const button = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });
const say = (text, keep) => { $('status').textContent = text; $('status').hidden = !text; clearTimeout(say.t); if (!keep) say.t = setTimeout(() => $('status').hidden = true, 6000); };

async function api(path, options = {}, raw) {
  const r = await fetch(REPO + path, { ...options, cache: 'no-store', headers: { Authorization: 'Bearer ' + token, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' } });
  if (!r.ok) {
    const e = new Error({ 401: 'The token is wrong or has expired.', 403: 'GitHub refused. Check the token’s permissions, or wait a few minutes.', 404: 'Repository not found for this token.', 409: 'The repository changed. Try again.', 422: 'The repository changed. Try again.' }[r.status] || `GitHub error ${r.status}.`);
    e.status = r.status; throw e;
  }
  return r.json();
}
const post = (path, body, method = 'POST') => api(path, { method, body: JSON.stringify(body) });
let BRANCH = CONFIG.branch; // otherwise read from the repository at sign-in
const latest = async () => (await api(`/git/ref/heads/${BRANCH}`)).object.sha;
const loadIndex = async ref => normalize(await api(`/contents/${INDEX}?ref=${ref}`, {}, true));

// Every folder, at any depth. "locked" folders are the fixed structure.
function folders(index = data) {
  const out = [], walk = (list, parent, label, depth) => list.forEach(node => {
    const id = `${parent}/${node.folder}`, name = `${label} / ${node.title}`;
    const fixed = depth === 0 && (parent === 'archive' ? STRUCTURE.archive : STRUCTURE.semesters[parent.slice(2)] || []).some(f => f[0] === node.folder);
    node.files ||= [];
    out.push({ id, label: name, node, list, parent, locked: fixed, files: node.files, dir: id.replace(/^s\//, 'semester-') });
    walk(node.folders || [], id, name, depth + 1);
  });
  for (const n in index.semesters) walk(index.semesters[n], 's/' + n, 'Semester ' + n, 0);
  walk(index.archive, 'archive', 'Archive', 0);
  return out;
}
const folder = (id, index) => folders(index).find(f => f.id === id);
// Places that can hold folders: the fixed levels and every folder.
const container = (id, index) => id === 'archive' ? index.archive : /^s\/\d$/.test(id) ? index.semesters[id.slice(2)]
  : (f => f && (f.node.folders ||= []))(folder(id, index));
const places = () => [...[1,2,3,4,5,6,7,8].map(n => ['s/' + n, 'Semester ' + n]), ['archive', 'Archive'], ...folders().map(f => [f.id, f.label])];
const within = node => [...node.files, ...(node.folders || []).flatMap(within)];
// Files in the trash still count, so their contents are kept until deleted for good.
const paths = index => new Set([...folders(index).flatMap(f => f.files),
  ...index.trash.flatMap(t => t.type === 'file' ? [t.item] : within(t.item))].map(f => f.path));
const today = () => new Date().toLocaleDateString('en-CA');
const clean = name => name.replace(/[\/\\#?%\x00-\x1f]+/g, '-').replace(/^\.+/, '').trim() || 'file';
function freeName(name, files, keep) {
  const dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  let out = name, i = 2;
  while (files.some(f => f !== keep && f.name.toLowerCase() === out.toLowerCase())) out = `${stem} (${i++})${ext}`;
  return out;
}
// Web pages and scripts are stored as plain text so they can never run on the site.
function freePath(index, dir, name) {
  const used = paths(index), safe = /\.(html?|xhtml|svg|xml|m?js)$/i.test(name) ? name + '.txt' : name;
  let path = `sandbox/content/${dir}/${safe}`, i = 2;
  while (used.has(path)) path = `sandbox/content/${dir}/${i++}-${safe}`;
  return path;
}

// Every action is one commit: the file changes and the file list change together.
async function commit(message, change) {
  if (busy) return say('Please wait for the current change to finish.');
  busy = true; say('Saving…', true);
  try {
    const head = await latest(), tree = (await api(`/git/commits/${head}`)).tree.sha;
    const index = await loadIndex(head), before = paths(index);
    const all = (await api(`/git/trees/${tree}?recursive=1`)).tree;
    const sha = Object.fromEntries(all.map(x => [x.path, x.sha]));
    const added = {};
    await change(index, added);
    index.rev = Date.now();
    const after = paths(index), entry = (path, id) => ({ path, mode: '100644', type: 'blob', sha: id });
    const changes = [
      ...Object.entries(added).map(([path, id]) => entry(path, id)),
      ...[...before].filter(p => !after.has(p) && sha[p]).map(p => entry(p, null)),
      { path: INDEX, mode: '100644', type: 'blob', content: JSON.stringify(index, null, 1) }];
    const next = await post('/git/trees', { base_tree: tree, tree: changes });
    const made = await post('/git/commits', { message, tree: next.sha, parents: [head] });
    await post(`/git/refs/heads/${BRANCH}`, { sha: made.sha }, 'PATCH');
    data = index; Site.setData(index); watch(index.rev);
  } catch (e) { say('Not saved. ' + e.message); }
  busy = false;
}
async function watch(rev) {
  say('Saved. Publishing to the site, usually 1–2 minutes…', true);
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, i ? 8000 : 2000));
    try { if ((await (await fetch(`${INDEX}?t=${Date.now()}`)).json()).rev >= rev) return say('✓ Published. Students can see the change.'); } catch {}
  }
  say('Saved, but publishing is slow. Check the Actions tab on GitHub.');
}

// One pop-up for every question. Resolves with the answers, or null if cancelled.
function ask(title, note, fields, ok) {
  const d = $('dialog'), inputs = {};
  const rows = fields.map(f => {
    const input = f.options ? el('select', {}, ...f.options.map(([value, textContent]) => el('option', { value, textContent }))) : el('input', { autocomplete: 'off' });
    if (f.value) input.value = f.value;
    if (f.placeholder) input.placeholder = f.placeholder;
    inputs[f.key] = input;
    return el('label', { textContent: f.label }, input);
  });
  return new Promise(done => {
    d.returnValue = '';
    const form = el('form', { method: 'dialog' }, el('h2', { textContent: title }), el('p', { textContent: note }), ...rows,
      el('div', { className: 'bar' }, button('Cancel', () => d.close()), el('button', { value: 'ok', textContent: ok, className: 'primary' })));
    d.replaceChildren(form);
    d.onclose = () => done(d.returnValue === 'ok' ? Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value.trim()])) : null);
    d.showModal();
  });
}

const toBase64 = file => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(file); });
const blob = async file => (await post('/git/blobs', { content: await toBase64(file), encoding: 'base64' })).sha;

async function upload(list) {
  const files = [...list], target = folder(where);
  if (!files.length) return;
  if (!target) return say('Choose a course folder first.');
  const big = files.find(f => f.size > LIMIT);
  if (big) return say(`${big.name} is over 50 MB. Nothing was uploaded.`);
  // An optional title for the website. The file itself keeps its own name.
  const stem = n => n.lastIndexOf('.') > 0 ? n.slice(0, n.lastIndexOf('.')) : n;
  const typed = await ask(files.length === 1 ? 'Upload a file' : `Upload ${files.length} files`, 'Add a title to show on the website, or leave it empty to use the file name. The file is not renamed.',
    files.map((f, i) => ({ key: 'n' + i, placeholder: stem(f.name), label: `Title for “${f.name}” (optional)` })), 'Upload');
  if (!typed) return;
  const names = files.map(f => clean(f.name));
  const titles = files.map((f, i) => typed['n' + i] && typed['n' + i] !== stem(f.name) ? { title: typed['n' + i] } : {});
  let mode = 'keep';
  if (names.some(n => target.files.some(x => x.name.toLowerCase() === n.toLowerCase()))) {
    const a = await ask('Some names already exist', 'Nothing is overwritten without your choice.', [{ key: 'mode', label: 'Choose', options: [['keep', 'Keep both'], ['replace', 'Replace the old file']] }], 'Continue');
    if (!a) return;
    mode = a.mode;
  }
  await commit(`Upload ${files.length} file(s)`, async (index, added) => {
    const t = folder(where, index);
    for (const [i, f] of files.entries()) {
      say(`Uploading ${i + 1} of ${files.length}: ${names[i]}`, true);
      const id = await blob(f);
      let name = names[i];
      const old = t.files.find(x => x.name.toLowerCase() === name.toLowerCase());
      let kept = {};
      if (old && mode === 'replace') { if (old.title) kept = { title: old.title }; swap(index, t, old); }
      else name = freeName(name, t.files);
      const path = freePath(index, t.dir, name);
      t.files.push({ name, ...kept, ...titles[i], path, size: f.size, added: today() });
      added[path] = id;
    }
  });
}
// Replacing a current Archive document keeps the old one under "Older versions".
function swap(index, t, old) {
  t.files.splice(t.files.indexOf(old), 1);
  const older = t.id === 'archive/general' && folder('archive/older', index);
  if (older) older.files.push({ ...old, name: freeName(`${old.added} ${old.name}`, older.files) });
}
function replaceOne(file) {
  const input = el('input', { type: 'file' });
  input.onchange = async () => {
    const f = input.files[0];
    if (!f) return;
    if (f.size > LIMIT) return say(`${f.name} is over 50 MB.`);
    if (!await ask('Replace this file?', `“${file.name}” will get the contents of “${f.name}” and keep its place.`, [], 'Replace')) return;
    await commit('Replace ' + file.name, async (index, added) => {
      const t = folder(where, index), old = t.files.find(x => x.name === file.name), id = await blob(f);
      const ext = n => n.slice(n.lastIndexOf('.')).toLowerCase();
      const name = ext(f.name) === ext(old.name) ? old.name : freeName(clean(f.name), t.files, old);
      swap(index, t, old);
      const path = freePath(index, t.dir, name);
      t.files.push({ name, ...(old.title && { title: old.title }), path, size: f.size, added: today() });
      added[path] = id;
    });
  };
  input.click();
}
// A "ref" points at a file {dir, name} or at a folder {id}.
const split = id => ({ dir: id.slice(0, id.lastIndexOf('/')), name: decodeURIComponent(id.slice(id.lastIndexOf('/') + 1)) });
const refOf = (id, index = data) => folder(id, index) ? { id } : split(id);
const find = (ref, index) => {
  const f = folder(ref.id || ref.dir, index);
  const item = ref.id ? f?.node : f?.files.find(x => x.name === ref.name);
  if (!item) throw new Error('That item is no longer there. Reload the page.');
  if (ref.id && f.locked) throw new Error('This is a fixed folder. It cannot be changed.');
  return { item, list: ref.id ? f.list : f.files, parent: ref.id ? f.parent : f.id };
};
const slugOf = title => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'folder';
function addFolder(list, node) {
  let slug = slugOf(node.title), title = node.title, i = 2;
  while (list.some(x => x.folder === slug || x.title.toLowerCase() === title.toLowerCase())) { slug = `${slugOf(node.title)}-${i}`; title = `${node.title} (${i++})`; }
  list.push({ ...node, folder: slug, title });
}
// Put a file or folder into a destination.
function put(index, type, item, to) {
  if (type === 'folder') {
    const list = container(to, index);
    if (!list) throw new Error('That folder no longer exists.');
    return addFolder(list, item);
  }
  const target = folder(to, index);
  if (!target) throw new Error('Files go inside a folder, not directly in a semester.');
  target.files.push({ ...item, name: freeName(item.name, target.files) });
}
async function rename(ref) {
  const old = ref.id ? folder(ref.id).node.title : ref.name;
  // Files have a website title and a file name. The extension stays so the file still opens.
  const ext = !ref.id && old.lastIndexOf('.') > 0 ? old.slice(old.lastIndexOf('.')) : '';
  const shown = old.slice(0, old.length - ext.length), title = ref.id ? '' : find(ref, data).item.title || '';
  const a = await ask('Rename', ext ? `The type stays ${ext.slice(1).toUpperCase()}.` : '', ref.id ? [{ key: 'name', label: 'Folder name', value: old }]
    : [{ key: 'title', label: 'Title on the website (optional)', value: title, placeholder: shown }, { key: 'name', label: 'File name, used when downloading', value: shown }], 'Save');
  if (!a || !a.name) return;
  if (ext && !a.name.toLowerCase().endsWith(ext.toLowerCase())) a.name += ext;
  if (a.name === old && (ref.id || a.title === title)) return;
  await commit('Rename ' + old, index => {
    const { item, list } = find(ref, index), others = list.filter(x => x !== item);
    if (!ref.id) { item.name = freeName(clean(a.name), others); if (a.title) item.title = a.title; else delete item.title; }
    else if (others.some(x => x.title.toLowerCase() === a.name.toLowerCase())) throw new Error('A folder with that name already exists.');
    else item.title = a.name;
  });
}
async function transfer(refs, copy) {
  const verb = copy ? 'Copy' : 'Move';
  const options = places().filter(([id]) => !refs.some(r => r.id && (id === r.id || id.startsWith(r.id + '/'))) && (refs.some(r => !r.id) ? folder(id) : true));
  const a = await ask(`${verb} ${refs.length} item(s)`, '', [{ key: 'to', label: 'Destination', options }], verb);
  if (a) await commit(`${verb} ${refs.length} item(s)`, index => refs.forEach(ref => {
    const { item, list, parent } = find(ref, index);
    if (!copy && parent === a.to) return;
    if (!copy) list.splice(list.indexOf(item), 1);
    put(index, ref.id ? 'folder' : 'file', structuredClone(item), a.to);
  }));
}
// Deleting only moves things to the trash, which Master Control manages.
async function remove(refs) {
  if (!await ask(`Delete ${refs.length} item(s)?`, 'They disappear from the website. They can be restored from Master Control.', [], 'Delete')) return;
  await commit(`Delete ${refs.length} item(s)`, index => refs.forEach(ref => {
    const { item, list, parent } = find(ref, index);
    list.splice(list.indexOf(item), 1);
    index.trash.push({ key: crypto.randomUUID(), type: ref.id ? 'folder' : 'file', from: parent, by: user, at: today(), item });
  }));
}
async function newFolder(at) {
  const a = await ask('New folder', '', [{ key: 'title', label: 'Folder name' }], 'Create');
  if (a?.title) await commit('New folder ' + a.title, index => {
    const list = container(at, index);
    if (list.some(x => x.title.toLowerCase() === a.title.toLowerCase())) throw new Error('A folder with that name already exists.');
    addFolder(list, { title: a.title, code: '', files: [] });
  });
}

// ---- Master Control ----
let tab = 'Deleted';
const restore = key => commit('Restore an item', index => {
  const t = index.trash.find(x => x.key === key);
  if (!t) throw new Error('It is no longer in the trash.');
  let to = t.from;
  // If the old place is gone, use the nearest one that still exists.
  while (to.includes('/') && !(t.type === 'file' ? folder(to, index) : container(to, index))) to = to.slice(0, to.lastIndexOf('/'));
  if (t.type === 'file' && !folder(to, index)) to = 'archive/general';
  put(index, t.type, t.item, to);
  index.trash.splice(index.trash.indexOf(t), 1);
});
async function purge(keys) {
  const a = await ask(`Delete ${keys.length} item(s) for good?`, 'This removes them from the site. Git history can still hold a copy.', [{ key: 'word', label: 'Type DELETE to confirm' }], 'Delete for good');
  if (a?.word !== 'DELETE') return a && say('Nothing deleted: the word did not match.');
  await commit('Delete for good', index => { index.trash = index.trash.filter(t => !keys.includes(t.key)); });
}
const line = (title, note, ...actions) => el('div', { className: 'lead-row' }, el('span', {}, ...[title].flat(), el('small', { textContent: note })), ...actions);
function lead(refresh) {
  if (!active || !isLead) return [el('h1', { textContent: 'Master Control is restricted' }), el('p', { textContent: 'Sign in with a token that has the Administration permission to open it.' })];
  const body = el('div'), name = id => places().find(p => p[0] === id)?.[1] || 'a removed folder';
  if (tab === 'Deleted') {
    body.append(...[...data.trash].reverse().map(t => line(t.item.name ? fileLabel(t.item.name, false, t.item.title) : t.item.title, `${t.type}, from ${name(t.from)}, by ${t.by} on ${t.at}`,
      button('Restore', () => restore(t.key), 'plain'), button('Delete for good', () => purge([t.key]), 'plain'))));
    body.append(data.trash.length ? button('Empty trash', () => purge(data.trash.map(t => t.key)), 'plain') : el('p', { textContent: 'The trash is empty.' }));
  } else if (tab === 'All files') {
    const rows = folders().flatMap(f => f.files.map(x => line(fileLabel(x.name, false, x.title), f.label,
      el('a', { className: 'link', href: `#${f.id}/${encodeURIComponent(x.name)}`, textContent: 'Open' }), button('Delete', () => remove([{ dir: f.id, name: x.name }]), 'plain'))));
    const filter = el('input', { type: 'search', placeholder: 'Filter files', className: 'lead-filter', oninput: () => rows.forEach(r => r.hidden = !r.textContent.toLowerCase().includes(filter.value.toLowerCase())) });
    body.append(filter, ...rows);
  } else if (tab === 'Activity') {
    body.textContent = 'Loading…';
    api(`/commits?per_page=30&sha=${BRANCH}`).then(list => body.replaceChildren(...list.map(c => line(c.commit.message.split('\n')[0],
      `${c.author?.login || c.commit.author.name}, ${new Date(c.commit.author.date).toLocaleString('en-GB')}`)))).catch(e => body.textContent = e.message);
  } else {
    body.append(el('p', { textContent: 'Make one fine-grained token per Normal Admin, named after them, with Contents: Read and write only. Delete that token to end their access.' }),
      el('a', { className: 'solid', textContent: 'Manage tokens on GitHub', href: 'https://github.com/settings/personal-access-tokens', target: '_blank', rel: 'noopener' }));
  }
  return [el('h1', { textContent: 'Master Control' }), el('div', { className: 'tabs' }, ...['Deleted', 'All files', 'Activity', 'Admins'].map(t =>
    button(t === 'Deleted' ? `Deleted (${data.trash.length})` : t, () => { tab = t; refresh(); }, t === tab ? 'on' : ''))), body];
}

// ---- Admin actions on the normal website ----
let active = false, isLead = false, user = '';
const forget = () => { try { sessionStorage.removeItem('bscs:token'); localStorage.removeItem('bscs:token'); } catch {} };
const label = () => { $('adminlink').lastChild.textContent = active ? 'Sign out' : 'Admin sign in'; $('leadlink').hidden = !(active && isLead); $('role').hidden = !active; $('role').textContent = isLead ? 'Master' : 'Admin'; $('account-role').hidden = !active; $('account-role').textContent = 'Signed in as ' + (isLead ? 'Master Admin' : 'Normal Admin'); };

async function start() {
  token = read(sessionStorage) || read(localStorage);
  if (!token) return;
  try {
    const repo = await api('');
    if (!repo.permissions || !repo.permissions.push) throw new Error('This token cannot change files.');
    BRANCH = CONFIG.branch || repo.default_branch;
    user = (await (await fetch('https://api.github.com/user', { headers: { Authorization: 'Bearer ' + token } })).json()).login || 'admin';
    // The role comes from the token itself: only one with the Administration permission may list autolinks.
    isLead = await api('/autolinks').then(() => true, e => { if (e.status === 403 || e.status === 404) return false; throw e; });
    data = await loadIndex(await latest());
    active = true; label(); Site.setData(data); say(`Signed in as ${isLead ? 'Master' : 'Normal'} Admin.`);
  } catch (e) {
    if (e.status === 401 || /cannot change/.test(e.message)) forget();
    say('Admin sign-in failed. ' + e.message, true);
  }
}
function signOut() {
  if (busy) return say('Please wait for the current change to finish.');
  forget(); active = false; token = null; label(); say('Signed out.'); Site.refresh();
}
function bulk(run) {
  const refs = [...Site.selected].map(id => refOf(id)).filter(r => !r.id || (f => f && !f.locked)(folder(r.id)));
  return refs.length ? run(refs) : say('Fixed folders cannot be moved, copied or deleted. Select files or your own folders.');
}
function pickFiles(id) {
  const input = el('input', { type: 'file', multiple: true });
  input.onchange = () => { where = id; upload(input.files); };
  input.click();
}
// Extra entries for the ⋮ menu.
function items(it) {
  if (!active) return [];
  const ref = refOf(it.id), out = [];
  if (ref.id) {
    out.push(['Upload files here', () => pickFiles(ref.id)], ['New folder inside', () => newFolder(ref.id)]);
    if (folder(ref.id).locked) return out;
  } else {
    const file = folder(ref.dir)?.files.find(f => f.name === ref.name);
    if (!file) return [];
    out.push(['Replace', () => { where = ref.dir; replaceOne(file); }]);
  }
  return [...out, ['Rename', () => rename(ref)], ['Copy', () => transfer([ref], true)], ['Move', () => transfer([ref])], ['Delete', () => remove([ref])]];
}
const openFolder = () => { const id = location.hash.slice(1); return active && data && folder(id) ? id : null; };
// Buttons added to the page being shown.
function decorate() {
  if (!active || !data) return;
  const route = location.hash.slice(1), head = document.querySelector('#main .head'), id = openFolder();
  const bar = el('div', { className: 'admin-bar' });
  if (id) bar.append(button('Upload files', () => pickFiles(id), 'solid'));
  if (id || /^s\/\d$/.test(route) || route === 'archive') bar.append(button('New folder', () => newFolder(route), 'plain'));
  if (head && bar.children.length) head.after(bar);
  const count = document.getElementById('count');
  if (count) count.parentNode.append(' ', button('Copy', () => bulk(r => transfer(r, true)), 'plain'), ' ', button('Move', () => bulk(transfer), 'plain'), ' ', button('Delete', () => bulk(remove), 'plain'));
}
addEventListener('dragover', e => { if (openFolder()) e.preventDefault(); });
addEventListener('drop', e => { const id = openFolder(); if (!id) return; e.preventDefault(); where = id; upload(e.dataTransfer.files); });
addEventListener('beforeunload', e => { if (busy) e.preventDefault(); });
window.Manage = { start, signOut, items, decorate, lead, get active() { return active; } };
start();
})();
