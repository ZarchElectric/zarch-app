(() => {
'use strict';

/* ---------- helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (Number(n) || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const num = v => { const n = parseFloat(String(v).replace(/,/g, '')); return isFinite(n) ? n : 0; };
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = (n, w) => String(n).padStart(w, '0');
const when = ts => new Date(ts).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/* ---------- storage (swap this adapter for Google Drive in a later stage) ---------- */
const blank = () => ({ v: 1, customers: [], estimates: [], activity: [], seq: { est: 0 } });
const Store = {
  load() {
    try { const d = JSON.parse(localStorage.getItem('zarch.db')); return d && d.v === 1 ? d : blank(); }
    catch { return blank(); }
  },
  save(d) { localStorage.setItem('zarch.db', JSON.stringify(d)); }
};
let db = Store.load();
let user = (localStorage.getItem('zarch.user') || '').trim();
const persist = () => Store.save(db);
function log(type, text) {
  db.activity.push({ id: uid(), ts: Date.now(), user: user || 'Unknown', type, text });
  if (db.activity.length > 500) db.activity = db.activity.slice(-500);
}
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------- estimate math ---------- */
const linePrice = l => r2(num(l.qty) * num(l.cost) * (1 + num(l.markup) / 100));
const lineCost = l => r2(num(l.qty) * num(l.cost));
const totalsOf = lines => {
  const cost = r2(lines.reduce((s, l) => s + lineCost(l), 0));
  const price = r2(lines.reduce((s, l) => s + linePrice(l), 0));
  return { cost, price, profit: r2(price - cost), margin: price ? ((price - cost) / price) * 100 : 0 };
};
const blankLine = mk => ({ item: '', desc: '', qty: '1', cost: '', markup: String(mk) });
const newDraft = () => ({ id: null, number: null, customerId: '', newCust: null, jobName: '', notes: '', defMarkup: '20', lines: [blankLine(20)] });

/* ---------- app state ---------- */
let tab = 'summary';
let est = { mode: 'list', draft: null };
const view = $('#view');

function setTab(t) {
  tab = t;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  render(); window.scrollTo(0, 0);
}

function render() {
  $('#whoami').textContent = user;
  if (!user) return renderWho();
  ({ summary: renderSummary, estimates: renderEstimates, jobs: () => soon('Jobs', 'Job photos with notes', 2),
     invoices: () => soon('Invoices', 'Bill by % or $ from an estimate', 3), pl: () => soon('Profit & Loss', 'Per job and overall', 4),
     accounting: () => soon('Accounting', 'POs, receipts and email receipts', 4) }[tab])();
}

function soon(title, what, stage) {
  view.innerHTML = `<h2>${esc(title)}</h2><div class="card soon"><div class="big">Coming in stage ${stage}</div><div class="mute">${esc(what)}</div></div>`;
}

function renderWho() {
  view.innerHTML = `<h2>Welcome</h2><div class="card"><label>Your name (shown next to what you do)</label>
    <input id="who" placeholder="e.g. Cory" autocomplete="name" maxlength="40">
    <div class="btns"><button class="btn" data-action="setuser">Continue</button></div></div>`;
}

/* ---------- Summary ---------- */
function renderSummary() {
  const rows = db.activity.slice(-25).reverse();
  view.innerHTML = `
    <h2>Last 25 activities</h2>
    <div class="card">${rows.length ? rows.map(a => `<div class="act"><span class="dot"></span><div><div>${esc(a.text)}</div><div class="mute">${esc(a.user)} &middot; ${esc(when(a.ts))}</div></div></div>`).join('')
      : '<div class="empty">Nothing yet. Create your first estimate.</div>'}</div>
    <div class="btns"><button class="btn" data-action="newest">+ New estimate</button></div>
    <h3>Settings</h3>
    <div class="card">
      <label>Your name</label>
      <div class="row"><input id="who" value="${esc(user)}" maxlength="40"><button class="btn sm ghost" data-action="setuser">Save</button></div>
      <p class="mute">Data is saved on this device only for now. Shared sync through Google Drive is a later step, so use Backup regularly.</p>
      <div class="btns"><button class="btn ghost" data-action="import">Import customers (CSV)</button></div>
      <div class="btns"><button class="btn ghost" data-action="backup">Download backup</button><button class="btn ghost" data-action="restore">Restore backup</button></div>
      <input type="file" id="csvfile" accept=".csv,text/csv" hidden>
      <input type="file" id="bakfile" accept=".json,application/json" hidden>
    </div>`;
}

/* ---------- Estimates ---------- */
const custName = id => (db.customers.find(c => c.id === id) || {}).name || '';
const estTotal = e => totalsOf(e.lines).price;

function renderEstimates() {
  if (est.mode === 'edit') return renderEditor();
  const list = [...db.estimates].sort((a, b) => b.updated - a.updated);
  view.innerHTML = `<h2>Estimates</h2>
    <div class="btns nomt"><button class="btn" data-action="newest">+ New estimate</button></div>
    ${list.length ? list.map(e => `<div class="card" data-action="open" data-id="${esc(e.id)}">
      <div class="row between"><div><b>${esc(e.number)}</b> <span class="pill">${esc(e.status)}</span></div><div class="big">${money(estTotal(e))}</div></div>
      <div>${esc(custName(e.customerId))}${e.jobName ? ' &middot; ' + esc(e.jobName) : ''}</div>
      <div class="mute">${esc(when(e.updated))}</div></div>`).join('') : '<div class="card empty">No estimates yet.</div>'}`;
}

function editorTotalsHTML(lines) {
  const t = totalsOf(lines);
  return `<div class="t"><span>Your cost</span><span>${money(t.cost)}</span></div>
    <div class="t"><span>Profit (${t.margin.toFixed(1)}%)</span><span>${money(t.profit)}</span></div>
    <div class="t final"><span>Client total</span><span>${money(t.price)}</span></div>`;
}

function renderEditor() {
  const d = est.draft;
  const custOpts = `<option value="">Select customer...</option>` +
    [...db.customers].sort((a, b) => a.name.localeCompare(b.name)).map(c => `<option value="${esc(c.id)}"${d.customerId === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('') +
    `<option value="__new"${d.customerId === '__new' ? ' selected' : ''}>+ Add new customer...</option>`;
  const nc = d.newCust || {};
  view.innerHTML = `
    <div class="row between"><h2>${d.number ? esc(d.number) : 'New estimate'}</h2><button class="btn sm ghost" data-action="back">Back</button></div>
    <div class="card">
      <label>Customer</label><select data-f="customerId">${custOpts}</select>
      ${d.customerId === '__new' ? `<div class="card mt">
        <label>Customer name</label><input data-c="name" value="${esc(nc.name)}" maxlength="80">
        <div class="grid2"><div><label>Phone</label><input data-c="phone" inputmode="tel" value="${esc(nc.phone)}"></div>
        <div><label>Email</label><input data-c="email" inputmode="email" value="${esc(nc.email)}"></div></div>
        <label>Address</label><input data-c="address" value="${esc(nc.address)}"></div>` : ''}
      <label>Job / project name</label><input data-f="jobName" value="${esc(d.jobName)}" maxlength="100">
      <label>Default markup % for new items</label><input data-f="defMarkup" inputmode="decimal" value="${esc(d.defMarkup)}">
    </div>
    <h3>Items</h3>
    <div id="lines">${d.lines.map((l, i) => lineHTML(l, i)).join('')}</div>
    <div class="btns"><button class="btn ghost" data-action="additem">+ Add item</button></div>
    <h3>Notes</h3>
    <div class="card"><textarea data-f="notes" rows="3" maxlength="1000">${esc(d.notes)}</textarea></div>
    <div class="card totals" id="totals">${editorTotalsHTML(d.lines)}</div>
    <div class="btns"><button class="btn" data-action="save">Save estimate</button></div>
    ${d.id ? '<div class="btns"><button class="btn danger" data-action="delete">Delete estimate</button></div>' : ''}`;
}

function lineHTML(l, i) {
  return `<div class="card line">
    <button class="x" data-action="rmline" data-i="${i}" aria-label="Remove item">&times;</button>
    <div class="line-no">ITEM ${i + 1}</div>
    <label>Item</label><input data-i="${i}" data-f="item" value="${esc(l.item)}" maxlength="100">
    <label>Description</label><input data-i="${i}" data-f="desc" value="${esc(l.desc)}" maxlength="300">
    <div class="grid2"><div><label>Quantity</label><input data-i="${i}" data-f="qty" inputmode="decimal" value="${esc(l.qty)}"></div>
    <div><label>Unit cost ($)</label><input data-i="${i}" data-f="cost" inputmode="decimal" value="${esc(l.cost)}"></div></div>
    <div class="grid2"><div><label>Markup %</label><input data-i="${i}" data-f="markup" inputmode="decimal" value="${esc(l.markup)}"></div>
    <div><label>Client price</label><input readonly id="p-${i}" value="${linePrice(l).toFixed(2)}"></div></div></div>`;
}

function saveEstimate() {
  const d = est.draft;
  let custId = d.customerId;
  if (!custId) return toast('Pick a customer first');
  if (custId === '__new') {
    const n = (d.newCust && d.newCust.name || '').trim();
    if (!n) return toast('Enter the new customer name');
    const ex = db.customers.find(c => c.name.toLowerCase() === n.toLowerCase());
    if (ex) custId = ex.id;
    else {
      const c = { id: uid(), name: n, phone: (d.newCust.phone || '').trim(), email: (d.newCust.email || '').trim(), address: (d.newCust.address || '').trim() };
      db.customers.push(c); custId = c.id; log('customer', `Added customer ${c.name}`);
    }
  }
  const lines = d.lines.filter(l => l.item.trim() || l.desc.trim() || num(l.cost) || num(l.qty) && num(l.cost));
  if (!lines.length) return toast('Add at least one item');
  const now = Date.now();
  let e = d.id && db.estimates.find(x => x.id === d.id);
  const isNew = !e;
  if (isNew) { e = { id: uid(), number: 'EST-' + pad(++db.seq.est, 4), status: 'Draft', created: now }; db.estimates.push(e); }
  Object.assign(e, { customerId: custId, jobName: d.jobName.trim(), notes: d.notes.trim(), lines: lines.map(l => ({ ...l })), updated: now });
  log('estimate', `${isNew ? 'Created' : 'Updated'} estimate ${e.number} for ${custName(custId)} - ${money(estTotal(e))}`);
  persist(); est = { mode: 'list', draft: null }; toast('Saved ' + e.number); render();
}

/* ---------- CSV / backup ---------- */
function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
function importCustomers(text) {
  const rows = parseCSV(text.replace(/^\uFEFF/, ''));
  if (rows.length < 2) return toast('That file has no customers');
  const h = rows[0].map(x => x.trim().toLowerCase());
  const ix = k => h.indexOf(k);
  if (ix('name') < 0) return toast('CSV needs a "name" column');
  let added = 0;
  rows.slice(1).forEach(r => {
    const name = (r[ix('name')] || '').trim();
    if (!name || db.customers.some(c => c.name.toLowerCase() === name.toLowerCase())) return;
    db.customers.push({ id: uid(), name, phone: (r[ix('phone')] || '').trim(), email: (r[ix('email')] || '').trim(), address: (r[ix('address')] || '').trim() });
    added++;
  });
  if (added) log('customer', `Imported ${added} customers`);
  persist(); toast(`Imported ${added} customers`); render();
}
function readFile(input, cb) {
  const f = input.files && input.files[0]; if (!f) return;
  const rd = new FileReader(); rd.onload = () => cb(String(rd.result)); rd.readAsText(f); input.value = '';
}

/* ---------- events ---------- */
document.addEventListener('click', ev => {
  const nav = ev.target.closest('#tabs button'); if (nav) return setTab(nav.dataset.tab);
  const el = ev.target.closest('[data-action]'); if (!el) return;
  const a = el.dataset.action;
  if (a === 'setuser') {
    const v = ($('#who').value || '').trim(); if (!v) return toast('Enter your name');
    user = v; localStorage.setItem('zarch.user', v); toast('Saved'); return render();
  }
  if (a === 'newest') { est = { mode: 'edit', draft: newDraft() }; tab = 'estimates'; return setTab('estimates'); }
  if (a === 'open') { const e = db.estimates.find(x => x.id === el.dataset.id); if (!e) return;
    est = { mode: 'edit', draft: { id: e.id, number: e.number, customerId: e.customerId, newCust: null, jobName: e.jobName, notes: e.notes || '', defMarkup: '20', lines: e.lines.map(l => ({ ...l })) } }; return render(); }
  if (a === 'back') { est = { mode: 'list', draft: null }; return render(); }
  if (a === 'additem') { est.draft.lines.push(blankLine(num(est.draft.defMarkup))); renderEditor(); const ins = view.querySelectorAll('[data-f="item"]'); ins[ins.length - 1].focus(); return; }
  if (a === 'rmline') { const d = est.draft; if (d.lines.length > 1) d.lines.splice(+el.dataset.i, 1); else d.lines[0] = blankLine(num(d.defMarkup)); return renderEditor(); }
  if (a === 'save') return saveEstimate();
  if (a === 'delete') {
    if (!confirm('Delete this estimate?')) return;
    const e = db.estimates.find(x => x.id === est.draft.id);
    db.estimates = db.estimates.filter(x => x.id !== est.draft.id);
    if (e) log('estimate', `Deleted estimate ${e.number}`);
    persist(); est = { mode: 'list', draft: null }; toast('Deleted'); return render();
  }
  if (a === 'import') return $('#csvfile').click();
  if (a === 'restore') return $('#bakfile').click();
  if (a === 'backup') {
    const url = URL.createObjectURL(new Blob([JSON.stringify(db)], { type: 'application/json' }));
    const l = document.createElement('a'); l.href = url; l.download = `zarch-backup-${new Date().toISOString().slice(0, 10)}.json`; l.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000); return;
  }
});

view.addEventListener('input', ev => {
  const t = ev.target, d = est.draft; if (!d || tab !== 'estimates') return;
  if (t.dataset.c) { d.newCust = d.newCust || {}; d.newCust[t.dataset.c] = t.value; return; }
  const f = t.dataset.f; if (!f) return;
  if (t.dataset.i !== undefined) {
    const i = +t.dataset.i; d.lines[i][f] = t.value;
    const p = $('#p-' + i); if (p) p.value = linePrice(d.lines[i]).toFixed(2);
    $('#totals').innerHTML = editorTotalsHTML(d.lines);
  } else if (f !== 'customerId') d[f] = t.value;
});
view.addEventListener('change', ev => {
  const t = ev.target, d = est.draft;
  if (t.id === 'csvfile') return readFile(t, importCustomers);
  if (t.id === 'bakfile') return readFile(t, txt => {
    try { const n = JSON.parse(txt); if (n.v !== 1 || !Array.isArray(n.estimates)) throw 0;
      if (!confirm('Replace everything on this device with the backup?')) return;
      db = n; persist(); toast('Backup restored'); render(); } catch { toast('That is not a valid backup file'); } });
  if (d && t.dataset.f === 'customerId') { d.customerId = t.value; if (t.value === '__new' && !d.newCust) d.newCust = {}; renderEditor(); }
});

/* ---------- splash: electricity arcing across the gap in the Z ---------- */
function splash() {
  const sp = $('#splash'), cv = $('#arc'), img = $('.mark img');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const done = () => { sp.classList.add('hide'); setTimeout(() => sp.remove(), 600); };
  if (reduce) return setTimeout(done, 900);
  const ctx = cv.getContext('2d'); let W = 0, H = 0;
  const size = () => { const dpr = Math.min(devicePixelRatio || 1, 2); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size();
  const SX = .496, SY = .356;                       // the spark in the cut cable
  const ends = [[.74, .02], [.74, .12], [.23, .68], [.26, .66], [.74, .56], [.27, .67]]; // corners/edges of the Z
  const bolt = (x0, y0, x1, y1, jit, w) => {
    const n = 10, dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
    ctx.beginPath(); ctx.moveTo(x0, y0);
    for (let i = 1; i < n; i++) { const o = (Math.random() - .5) * jit * (1 - Math.abs(i / n - .5)); ctx.lineTo(x0 + dx * i / n + nx * o, y0 + dy * i / n + ny * o); }
    ctx.lineTo(x1, y1);
    ctx.shadowColor = '#4fd8ff'; ctx.shadowBlur = 14;
    ctx.strokeStyle = 'rgba(80,200,255,.35)'; ctx.lineWidth = w * 4; ctx.stroke();
    ctx.shadowBlur = 8; ctx.strokeStyle = 'rgba(150,230,255,.85)'; ctx.lineWidth = w * 2; ctx.stroke();
    ctx.shadowBlur = 0; ctx.strokeStyle = '#fff'; ctx.lineWidth = w; ctx.stroke();
  };
  const t0 = performance.now(); let last = 0;
  (function frame(now) {
    const t = now - t0;
    if (t > 2700) { ctx.clearRect(0, 0, W, H); return done(); }
    if (now - last > 70) {
      last = now; ctx.clearRect(0, 0, W, H);
      const x = SX * W, y = SY * H, k = Math.min(1, t / 700);       // arcs build up over the first 0.7s
      const g = ctx.createRadialGradient(x, y, 0, x, y, W * .12);
      g.addColorStop(0, `rgba(255,250,220,${.55 * k})`); g.addColorStop(1, 'rgba(255,220,120,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const short = 2 + (Math.random() * 3 | 0);
      for (let i = 0; i < short; i++) { const a = Math.random() * 6.283, r = W * (.05 + Math.random() * .13) * k; bolt(x, y, x + Math.cos(a) * r, y + Math.sin(a) * r, W * .03, 1.1); }
      if (Math.random() < .55 * k) { const e = ends[Math.random() * ends.length | 0]; bolt(x, y, e[0] * W, e[1] * H, W * .05, 1.4); }
    }
    requestAnimationFrame(frame);
  })(t0);
  if (!img.complete) img.addEventListener('load', size);
  addEventListener('resize', size);
}

/* ---------- start ---------- */
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
splash();
render();
})();
