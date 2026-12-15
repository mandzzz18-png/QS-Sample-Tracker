const XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';

// [key, label, type] in spreadsheet order
const FIELDS = [
  ['q', 'Q-number', 'text'],
  ['min', 'Min Number', 'text'],
  ['name', 'Project name', 'text'],
  ['count', 'Number of samples', 'number'],
  ['person', 'Person responsible', 'person'],
  ['received', 'Sample received', 'date'],
  ['potted', 'Potted', 'date'],
  ['backfilled', 'Back-filled', 'date'],
  ['polished', 'Polished', 'date'],
  ['checked', 'Checked Coated', 'date'],
  ['given', 'Given to QS Team', 'date'],
  ['comments', 'Comments', 'area'],
];
const STAGES = FIELDS.filter(f => f[2] === 'date');
const $ = id => document.getElementById(id);

let rows = [], team = [], editing = null, store;

const today = () => {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

// ---------- working days ----------
const DAY = 86400000;
const CLOSED = 'closed:'; // closed days are kept in the shared team list as "closed:FROM|TO|reason"
const isClosedEntry = t => String(t).startsWith(CLOSED);
const names = () => team.filter(t => !isClosedEntry(t));
let closedCache = { src: null, val: [] };
function closedRanges() {
  if (closedCache.src === team) return closedCache.val;
  const val = team.filter(isClosedEntry).map(t => {
    const [from, to, why = ''] = t.slice(CLOSED.length).split('|');
    return { raw: t, from, to: to || from, why };
  }).filter(r => /^\d{4}-\d\d-\d\d$/.test(r.from) && /^\d{4}-\d\d-\d\d$/.test(r.to));
  closedCache = { src: team, val };
  return val;
}

// South African public holidays (a Sunday holiday moves to the Monday)
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4,
    f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 22 * l) / 451), t = h + l - 7 * m + 114;
  return Date.UTC(y, Math.floor(t / 31) - 1, (t % 31) + 1);
}
const holidayCache = {};
function holidays(y) {
  if (holidayCache[y]) return holidayCache[y];
  const map = new Map();
  const add = (ms, name) => map.set(new Date(ms).toISOString().slice(0, 10), name);
  for (const [m, d, name] of [[0, 1, "New Year's Day"], [2, 21, 'Human Rights Day'], [3, 27, 'Freedom Day'],
    [4, 1, "Workers' Day"], [5, 16, 'Youth Day'], [7, 9, "National Women's Day"], [8, 24, 'Heritage Day'],
    [11, 16, 'Day of Reconciliation'], [11, 25, 'Christmas Day'], [11, 26, 'Day of Goodwill']]) {
    const ms = Date.UTC(y, m, d);
    add(ms, name);
    if (new Date(ms).getUTCDay() === 0 && !(m === 11 && d === 25)) add(ms + DAY, name + ' (observed)');
    if (m === 11 && d === 25 && new Date(ms).getUTCDay() === 0) add(ms + 2 * DAY, 'Christmas Day (observed)');
  }
  const e = easter(y);
  add(e - 2 * DAY, 'Good Friday');
  add(e + DAY, 'Family Day');
  return holidayCache[y] = map;
}
function isOff(ms) {
  const d = new Date(ms), wd = d.getUTCDay();
  if (wd === 0 || wd === 6) return true;
  const iso = d.toISOString().slice(0, 10);
  return holidays(d.getUTCFullYear()).has(iso) || closedRanges().some(r => iso >= r.from && iso <= r.to);
}
// Working days after `from` up to and including `to` (same day = 0); -1 if the dates are the wrong way round
function workdays(from, to) {
  const a = Date.parse(from), b = Date.parse(to);
  if (isNaN(a) || isNaN(b)) return null;
  if (b < a) return -1;
  let n = 0;
  for (let t = a + DAY; t <= b; t += DAY) if (!isOff(t)) n++;
  return n;
}
// Working days from "received" to "given to QS" (or to today while open)
const days = r => r.received ? workdays(r.received, r.given || today()) : null;
const fmtDate = iso => new Date(iso + 'T00:00:00Z')
  .toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const banner = text => { $('banner').textContent = text; $('banner').hidden = !text; };

// ---------- storage ----------
function localStore() {
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } };
  const save = () => {
    try {
      localStorage.setItem('rows', JSON.stringify(rows));
      localStorage.setItem('team', JSON.stringify(team));
    } catch { banner('This phone could not save the data.'); }
    render();
  };
  return {
    start() {
      rows = read('rows'); team = read('team');
      banner('Not connected yet: entries are saved on this phone only. See SETUP.md.');
      $('app').hidden = false; render();
    },
    add(data) { rows.push({ id: Date.now().toString(36), ...data }); save(); },
    update(id, data) { Object.assign(rows.find(r => r.id === id), data); save(); },
    remove(id) { rows = rows.filter(r => r.id !== id); save(); },
    setTeam(names) { team = names; save(); },
  };
}

// Shared data lives in a Google Sheet, reached through your Google script.
// Changes wait in a queue on the phone until the script has confirmed them.
function sheetStore(url) {
  const get = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { banner('This phone could not save the data.'); } };
  let login = get('login', null);
  let server = get('server', { rows: [], team: [] });
  let queue = get('queue', []);
  let busy = false;

  // What you see = what the sheet has, plus your changes still waiting
  function show() {
    rows = server.rows.map(r => ({ ...r })); team = server.team;
    for (const c of queue) {
      const row = rows.find(r => r.id === c.id);
      if (c.op === 'team') team = c.names;
      else if (c.op === 'remove') rows = rows.filter(r => r.id !== c.id);
      else if (row) Object.assign(row, c.data);
      else if (c.op === 'add') rows.push({ id: c.id, ...c.data });
    }
    render();
  }
  function screen() {
    $('login').hidden = !!login;
    $('app').hidden = $('menuBtn').hidden = !login;
    if (login) show();
  }
  async function call(who, command) {
    // Sent as plain text so the browser allows the request to Google
    const res = await fetch(url, { method: 'POST', body: JSON.stringify({ ...who, ...command }) });
    const out = await res.json();
    if (out.error) throw Object.assign(new Error(out.error), { fromScript: true });
    return out;
  }
  async function sync() {
    if (busy || !login) return;
    busy = true;
    const who = login;
    try {
      do {
        const next = queue[0];
        const out = await call(who, next || { op: 'list' });
        if (login !== who) break;
        if (next) { queue.shift(); put('queue', queue); }
        server = out; put('server', server);
        banner(''); show();
      } while (queue.length);
    } catch (e) {
      if (e.message === 'login') { login = null; put('login', null); screen(); $('loginError').textContent = 'Please sign in again.'; }
      else banner(e.fromScript ? 'Google script: ' + e.message
        : queue.length ? 'No connection: your changes will be sent later.' : 'No connection: showing the last saved list.');
    }
    busy = false;
  }
  const change = command => { queue.push(command); put('queue', queue); show(); sync(); };

  $('login').onsubmit = async e => {
    e.preventDefault();
    const who = { email: $('email').value.trim(), password: $('password').value };
    $('loginError').textContent = 'Signing in…';
    try {
      server = await call(who, { op: 'list' });
      login = who; put('login', who); put('server', server);
      $('password').value = ''; $('loginError').textContent = '';
      screen(); sync();
    } catch (err) {
      $('loginError').textContent = err.message === 'login' ? 'Wrong email or password.'
        : err.fromScript ? 'Google script: ' + err.message : 'Could not reach your Google script.';
    }
  };
  $('outBtn').onclick = () => {
    $('menuDlg').close();
    if (queue.length && !confirm('Some changes are not sent yet and will be lost. Sign out?')) return;
    login = null; queue = []; server = { rows: [], team: [] };
    put('login', null); put('queue', queue); put('server', server);
    banner(''); screen();
  };

  return {
    start() {
      $('outBtn').hidden = false;
      screen(); sync();
      setInterval(() => document.hidden || sync(), 30000);
      document.addEventListener('visibilitychange', () => document.hidden || sync());
      addEventListener('online', sync);
    },
    add(data) { change({ op: 'add', id: crypto.randomUUID(), data }); },
    update(id, data) { change({ op: 'update', id, data }); },
    remove(id) { change({ op: 'remove', id }); },
    setTeam(names) { change({ op: 'team', names }); },
  };
}

// ---------- screen ----------
const people = () => [...new Set([...names(), ...rows.map(r => r.person)].filter(Boolean))];

// Sorted as chosen; entries with that field empty stay at the bottom
function bySort(a, b) {
  const mode = $('sort').value;
  const key = mode.startsWith('q') ? 'q' : 'received';
  if (!a[key] || !b[key]) return !a[key] - !b[key];
  const order = String(a[key]).localeCompare(String(b[key]), undefined, { numeric: true, sensitivity: 'base' });
  return mode === 'old' || mode === 'qup' ? order : -order;
}

function render() {
  const who = $('who').value;
  const status = document.querySelector('#tabs .on').dataset.v;
  $('who').replaceChildren(new Option('Everyone', ''), ...people().map(p => new Option(p, p)));
  $('who').value = people().includes(who) ? who : '';

  const term = $('search').value.trim().toLowerCase();
  const shown = rows.filter(r =>
    (status === 'all' || (status === 'done') === !!r.given) &&
    (!$('who').value || r.person === $('who').value) &&
    `${r.q} ${r.min} ${r.name}`.toLowerCase().includes(term))
    .sort(bySort);

  $('count').textContent = shown.length
    ? `${shown.length} project(s) · ${shown.reduce((n, r) => n + (Number(r.count) || 0), 0)} sample(s)`
    : 'Nothing to show.';

  $('list').replaceChildren(...shown.map(r => {
    const lastAt = STAGES.reduce((at, [k], i) => r[k] ? i : at, -1);
    const last = STAGES[lastAt];
    const next = STAGES[lastAt + 1]; // the stage to do next, if any
    const d = days(r);
    const card = el('button', { type: 'button', className: 'card', onclick: () => openEditor(r) },
      el('div', { className: 'top' },
        el('span', { textContent: [r.q, r.name].filter(Boolean).join(' · ') || '(no name)' }),
        el('span', { className: 'pill', textContent: last ? last[1] : 'Not received' })),
      el('div', { className: 'muted', textContent: [
        r.min && 'Min ' + r.min, r.count && r.count + ' samples', r.person || 'Unassigned',
        d !== null && d >= 0 && d + (d === 1 ? ' working day' : ' working days'),
      ].filter(Boolean).join(' · ') }),
      el('div', { className: 'bar' }, ...STAGES.map(([k]) => el('i', { className: r[k] ? 'on' : '' }))));
    const quick = next ? [el('button', { type: 'button', className: 'next', textContent: `+ ${next[1]} today`,
      onclick: () => store.update(r.id, { [next[0]]: today() }) })] : [];
    return el('li', {}, card, ...quick);
  }));
  if ($('closedDlg').open) renderClosed();
}

function showDays() {
  const d = days({ received: $('f_received').value, given: $('f_given').value });
  $('days').textContent = d === null ? '' :
    d < 0 ? 'Check the dates: QS date is before the received date.' :
    $('f_given').value ? `Working days to complete samples: ${d}` : `Working days so far: ${d}`;
}

function openEditor(row) {
  editing = row || null;
  $('formTitle').textContent = row ? 'Edit project' : 'New project';
  $('delBtn').hidden = !row;
  $('fields').replaceChildren(...FIELDS.map(([key, label, type]) => {
    let input;
    if (type === 'area') input = el('textarea', { rows: 3 });
    else if (type === 'person') {
      input = el('select');
      input.append(new Option('Unassigned', ''), ...people().map(p => new Option(p, p)));
    } else input = el('input', { type, ...(type === 'number' && { min: 0, inputMode: 'numeric' }) });
    input.id = 'f_' + key;
    input.value = row?.[key] ?? '';
    if (type !== 'date') return el('label', { className: key === 'name' || key === 'comments' ? 'wide' : '' }, label, input);
    input.oninput = showDays;
    return el('div', { className: 'date' }, el('label', { htmlFor: input.id, textContent: label }), input,
      el('button', { type: 'button', textContent: 'Today', onclick: () => { input.value = today(); showDays(); } }));
  }));
  showDays();
  $('editor').showModal();
}

$('form').onsubmit = e => {
  e.preventDefault();
  const data = Object.fromEntries(FIELDS.map(([k]) => [k, $('f_' + k).value.trim()]));
  if (!data.q && !data.name) return alert('Enter a Q-number or project name.');
  if (editing) {
    // Send only what changed, so a colleague's edit to another field survives
    const changed = Object.fromEntries(Object.entries(data).filter(([k, v]) => v !== (editing[k] ?? '')));
    if (Object.keys(changed).length) store.update(editing.id, changed);
  } else store.add(data);
  $('editor').close();
};
$('delBtn').onclick = () => {
  if (confirm('Delete this project for everyone?')) { store.remove(editing.id); $('editor').close(); }
};
$('cancelBtn').onclick = () => $('editor').close();
$('addBtn').onclick = () => openEditor();
$('search').oninput = $('who').onchange = render;
$('tabs').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x === b));
  render();
};
try { $('sort').value = localStorage.getItem('sort') || 'new'; } catch {}
$('sort').onchange = () => { try { localStorage.setItem('sort', $('sort').value); } catch {} render(); };

// ---------- menu ----------
$('menuBtn').onclick = () => $('menuDlg').showModal();
$('menuClose').onclick = () => $('menuDlg').close();
$('teamBtn').onclick = () => { $('menuDlg').close(); $('teamNames').value = names().join('\n'); $('teamDlg').showModal(); };
$('teamCancel').onclick = () => $('teamDlg').close();
$('teamForm').onsubmit = e => {
  e.preventDefault();
  store.setTeam([...$('teamNames').value.split('\n').map(s => s.trim()).filter(Boolean), ...team.filter(isClosedEntry)]);
  $('teamDlg').close();
};

// ---------- closed days ----------
function renderClosed() {
  const list = closedRanges().sort((a, b) => b.from.localeCompare(a.from));
  $('closedList').replaceChildren(...list.map(r => el('li', {},
    el('span', { textContent: [fmtDate(r.from) + (r.to !== r.from ? ' – ' + fmtDate(r.to) : ''), r.why].filter(Boolean).join(' · ') }),
    el('button', { type: 'button', className: 'danger', textContent: 'Remove',
      onclick: () => store.setTeam(team.filter(t => t !== r.raw)) }))));
  const y = new Date().getFullYear();
  $('holList').replaceChildren(...[y, y + 1].flatMap(yr => [...holidays(yr)].sort()
    .map(([iso, name]) => el('li', {}, el('span', { textContent: name }), el('span', { textContent: fmtDate(iso) })))));
}
$('closedBtn').onclick = () => { $('menuDlg').close(); renderClosed(); $('closedDlg').showModal(); };
$('closedDone').onclick = () => $('closedDlg').close();
$('closedForm').onsubmit = e => {
  e.preventDefault();
  const from = $('closedFrom').value, to = $('closedTo').value || from;
  if (to < from) return alert('The end date is before the start date.');
  const why = $('closedWhy').value.replace(/[|\n]/g, ' ').trim();
  store.setTeam([...team, `${CLOSED}${from}|${to}|${why}`]);
  $('closedFrom').value = $('closedTo').value = $('closedWhy').value = '';
};

// ---------- Excel export ----------
const loadScript = src => new Promise((ok, fail) =>
  document.head.append(el('script', { src, onload: ok, onerror: () => { fail(new Error('offline')); } })));

$('exportBtn').onclick = async () => {
  $('menuDlg').close();
  try { if (!window.XLSX) await loadScript(XLSX_URL); }
  catch { return alert('Connect to the internet to export.'); }
  const cols = FIELDS.map(f => f[1]);
  cols.splice(cols.indexOf('Comments'), 0, 'Working days to complete samples');
  const data = [...rows].sort(bySort).map(r => {
    const o = Object.fromEntries(FIELDS.map(([k, label, type]) =>
      [label, type === 'number' && r[k] ? Number(r[k]) : r[k] || '']));
    o['Working days to complete samples'] = r.given ? days(r) ?? '' : '';
    return o;
  });
  const sheet = XLSX.utils.json_to_sheet(data, { header: cols });
  sheet['!cols'] = cols.map(c => ({ wch: c === 'Comments' ? 40 : 18 }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Samples');
  XLSX.writeFile(book, `samples-${today()}.xlsx`);
};

// ---------- start ----------
try {
  store = window.SCRIPT_URL ? sheetStore(window.SCRIPT_URL) : localStore();
  store.start();
} catch (e) {
  banner('Could not start. Check your internet connection and config.js, then reload.');
  console.error(e);
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
