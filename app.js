(() => {
'use strict';

/* ---------- helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (Number(n) || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const num = v => { const n = parseFloat(String(v).replace(/[$,]/g, '')); return isFinite(n) ? n : 0; };
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const when = ts => new Date(ts).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const longDate = ts => new Date(ts).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const todayISO = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const COMPANY = { name: 'Zarch Electric', legal: 'Zarch Electrical Contractors LLC', a1: '660 Cottonmouth Drive', a2: 'Osteen, FL 32764', phone: '(407) 505-8895', email: 'admin@zarchelectric.com' };
const DEFAULT_TERMS = 'This proposal is valid for 30 days from the date above.\nPrices are based on the scope described. Changes to the scope may change the price.';

/* ---------- storage (swap this adapter for Google Drive in a later stage) ---------- */
const blank = () => ({ v: 1, customers: [], estimates: [], catalog: [], activity: [], seq: { est: 1004 } });
const Store = {
  load() {
    try {
      const d = JSON.parse(localStorage.getItem('zarch.db'));
      if (!d || d.v !== 1) return blank();
      d.catalog = d.catalog || []; d.seq = d.seq || {}; d.seq.est = Math.max(d.seq.est || 0, 1004);
      return d;
    } catch { return blank(); }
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
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

/* ---------- estimate math ---------- */
const linePrice = l => r2(num(l.qty) * num(l.cost) * (1 + num(l.markup) / 100));
const lineCost = l => r2(num(l.qty) * num(l.cost));
const totalsOf = (lines, taxRate) => {
  const cost = r2(lines.reduce((s, l) => s + lineCost(l), 0));
  const price = r2(lines.reduce((s, l) => s + linePrice(l), 0));
  const tax = r2(price * num(taxRate) / 100);
  return { cost, price, tax, total: r2(price + tax), profit: r2(price - cost), margin: price ? ((price - cost) / price) * 100 : 0 };
};
const blankLine = mk => ({ item: '', desc: '', qty: '1', cost: '', markup: String(mk) });
const newDraft = () => ({ id: null, number: null, customerId: '', newCust: null, jobName: '', scope: '', terms: DEFAULT_TERMS, taxRate: '0', defMarkup: '20', lines: [blankLine(20)] });

/* ---------- app state ---------- */
let tab = 'summary';
let est = { sub: 'estimates', mode: 'list', draft: null, viewId: null, picker: false };
let cat = { mode: 'list', draft: null };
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
      <div class="btns"><button class="btn ghost" data-action="import-cust">Import customers (CSV)</button></div>
      <div class="btns"><button class="btn ghost" data-action="import-cat">Import price catalog (CSV)</button></div>
      <div class="btns"><button class="btn ghost" data-action="backup">Download backup</button><button class="btn ghost" data-action="restore">Restore backup</button></div>
      <input type="file" id="csvfile" accept=".csv,text/csv" hidden>
      <input type="file" id="catfile" accept=".csv,text/csv" hidden>
      <input type="file" id="bakfile" accept=".json,application/json" hidden>
    </div>`;
}

/* ---------- Estimates tab (estimates / catalog / proposal) ---------- */
const custOf = id => db.customers.find(c => c.id === id) || {};
const custName = id => custOf(id).name || '';
const estTotal = e => totalsOf(e.lines, e.taxRate).total;
const seg = () => `<div class="seg"><button data-action="sub" data-s="estimates" class="${est.sub === 'estimates' ? 'on' : ''}">Estimates</button><button data-action="sub" data-s="catalog" class="${est.sub === 'catalog' ? 'on' : ''}">Price catalog</button></div>`;

function renderEstimates() {
  if (est.mode === 'proposal') return renderProposal();
  if (est.mode === 'edit') return renderEditor();
  if (est.sub === 'catalog') return renderCatalog();
  const list = [...db.estimates].sort((a, b) => b.updated - a.updated);
  view.innerHTML = `${seg()}
    <div class="btns nomt"><button class="btn" data-action="newest">+ New estimate</button></div>
    ${list.length ? list.map(e => `<div class="card" data-action="open" data-id="${esc(e.id)}">
      <div class="row between"><div><b>${esc(e.number)}</b> <span class="pill">${esc(e.status)}</span></div><div class="big">${money(estTotal(e))}</div></div>
      <div>${esc(custName(e.customerId))}${e.jobName ? ' &middot; ' + esc(e.jobName) : ''}</div>
      <div class="mute">${esc(when(e.updated))}</div></div>`).join('') : '<div class="card empty">No estimates yet.</div>'}`;
}

function editorTotalsHTML(d) {
  const t = totalsOf(d.lines, d.taxRate);
  return `<div class="t"><span>Your cost</span><span>${money(t.cost)}</span></div>
    <div class="t"><span>Profit (${t.margin.toFixed(1)}%)</span><span>${money(t.profit)}</span></div>
    <div class="t"><span>Subtotal</span><span>${money(t.price)}</span></div>
    ${t.tax ? `<div class="t"><span>Sales tax</span><span>${money(t.tax)}</span></div>` : ''}
    <div class="t final"><span>Client total</span><span>${money(t.total)}</span></div>`;
}

function renderEditor() {
  const d = est.draft;
  if (est.picker) return renderPicker();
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
      <div class="grid2"><div><label>Default markup % for new items</label><input data-f="defMarkup" inputmode="decimal" value="${esc(d.defMarkup)}"></div>
      <div><label>Sales tax %</label><input data-f="taxRate" inputmode="decimal" value="${esc(d.taxRate)}"></div></div>
    </div>
    <h3>Items</h3>
    <div id="lines">${d.lines.map((l, i) => lineHTML(l, i)).join('')}</div>
    <div class="btns"><button class="btn ghost" data-action="additem">+ Add item</button><button class="btn ghost" data-action="picker">From catalog</button></div>
    <h3>Scope of work (shown on the proposal)</h3>
    <div class="card"><textarea data-f="scope" rows="4" maxlength="2000" placeholder="Describe what is included...">${esc(d.scope)}</textarea></div>
    <h3>Terms</h3>
    <div class="card"><textarea data-f="terms" rows="4" maxlength="1500">${esc(d.terms)}</textarea></div>
    <div class="card totals" id="totals">${editorTotalsHTML(d)}</div>
    <div class="btns"><button class="btn ghost" data-action="save">Save</button><button class="btn" data-action="saveview">Save &amp; view proposal</button></div>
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
    <div><label>Client price</label><input readonly id="p-${i}" value="${linePrice(l).toFixed(2)}"></div></div>
    <button class="star" data-action="tocat" data-i="${i}">Save to price catalog</button></div>`;
}

/* ---------- catalog picker (inside an estimate) ---------- */
const expired = c => c.valid && c.valid < todayISO();
function catRowsHTML(q, action) {
  const k = q.trim().toLowerCase();
  const list = db.catalog.filter(c => !k || (c.item + ' ' + c.desc + ' ' + c.supplier).toLowerCase().includes(k)).sort((a, b) => a.item.localeCompare(b.item));
  if (!list.length) return `<div class="card empty">${db.catalog.length ? 'No matches.' : 'The catalog is empty. Import a CSV from Summary &gt; Settings, or save items from an estimate.'}</div>`;
  return list.map(c => `<div class="card" data-action="${action}" data-id="${esc(c.id)}">
    <div class="row between"><b>${esc(c.item)}</b><span class="big">${money(c.cost)}${c.unit ? '<span class="mute"> /' + esc(c.unit) + '</span>' : ''}</span></div>
    ${c.desc ? `<div class="mute">${esc(c.desc)}</div>` : ''}
    <div class="mute">${[c.supplier, c.quote ? 'Quote ' + c.quote : ''].filter(Boolean).map(esc).join(' &middot; ')}${c.valid ? ` <span class="${expired(c) ? 'bad' : ''}">${expired(c) ? 'EXPIRED ' : 'valid to '}${esc(c.valid)}</span>` : ''}</div></div>`).join('');
}
function renderPicker() {
  view.innerHTML = `<div class="row between"><h2>Add from catalog</h2><button class="btn sm ghost" data-action="closepicker">Done</button></div>
    <input data-q="pick" placeholder="Search items, supplier..." autocomplete="off">
    <div id="catlist" class="mt">${catRowsHTML('', 'pick')}</div>`;
}

/* ---------- catalog management ---------- */
const newCat = () => ({ id: null, item: '', desc: '', unit: '', cost: '', markup: '', supplier: '', quote: '', valid: '' });
function renderCatalog() {
  if (cat.mode === 'edit') {
    const d = cat.draft;
    view.innerHTML = `<div class="row between"><h2>${d.id ? 'Edit item' : 'New catalog item'}</h2><button class="btn sm ghost" data-action="catback">Back</button></div>
      <div class="card">
        <label>Item</label><input data-k="item" value="${esc(d.item)}" maxlength="100">
        <label>Description</label><input data-k="desc" value="${esc(d.desc)}" maxlength="300">
        <div class="grid2"><div><label>Unit cost ($)</label><input data-k="cost" inputmode="decimal" value="${esc(d.cost)}"></div>
        <div><label>Unit (ea, ft, hr...)</label><input data-k="unit" value="${esc(d.unit)}" maxlength="12"></div></div>
        <div class="grid2"><div><label>Default markup % (optional)</label><input data-k="markup" inputmode="decimal" value="${esc(d.markup)}"></div>
        <div><label>Supplier</label><input data-k="supplier" value="${esc(d.supplier)}" maxlength="60"></div></div>
        <div class="grid2"><div><label>Quote #</label><input data-k="quote" value="${esc(d.quote)}" maxlength="40"></div>
        <div><label>Price valid until</label><input data-k="valid" type="date" value="${esc(d.valid)}"></div></div>
      </div>
      <div class="btns"><button class="btn" data-action="catsave">Save item</button></div>
      ${d.id ? '<div class="btns"><button class="btn danger" data-action="catdelete">Delete item</button></div>' : ''}`;
    return;
  }
  view.innerHTML = `${seg()}
    <div class="btns nomt"><button class="btn" data-action="catnew">+ Add catalog item</button></div>
    <input data-q="cat" placeholder="Search the catalog..." autocomplete="off">
    <p class="mute">${db.catalog.length} items. Tap an item to edit it.</p>
    <div id="catlist">${catRowsHTML('', 'catedit')}</div>`;
}

/* ---------- saving ---------- */
function saveEstimate() {
  const d = est.draft;
  let custId = d.customerId;
  if (!custId) { toast('Pick a customer first'); return null; }
  if (custId === '__new') {
    const n = (d.newCust && d.newCust.name || '').trim();
    if (!n) { toast('Enter the new customer name'); return null; }
    const ex = db.customers.find(c => c.name.toLowerCase() === n.toLowerCase());
    if (ex) custId = ex.id;
    else {
      const c = { id: uid(), name: n, company: '', phone: (d.newCust.phone || '').trim(), email: (d.newCust.email || '').trim(), address: (d.newCust.address || '').trim() };
      db.customers.push(c); custId = c.id; log('customer', `Added customer ${c.name}`);
    }
  }
  const lines = d.lines.filter(l => l.item.trim() || l.desc.trim() || num(l.cost));
  if (!lines.length) { toast('Add at least one item'); return null; }
  const now = Date.now();
  let e = d.id && db.estimates.find(x => x.id === d.id);
  const isNew = !e;
  if (isNew) { e = { id: uid(), number: `EST-${new Date().getFullYear()}-${++db.seq.est}`, status: 'Draft', created: now }; db.estimates.push(e); }
  Object.assign(e, { customerId: custId, jobName: d.jobName.trim(), scope: d.scope.trim(), terms: d.terms.trim(), taxRate: d.taxRate, lines: lines.map(l => ({ ...l })), updated: now });
  log('estimate', `${isNew ? 'Created' : 'Updated'} estimate ${e.number} for ${custName(custId)} - ${money(estTotal(e))}`);
  persist(); d.id = e.id; d.number = e.number; d.customerId = custId;
  return e;
}

/* ---------- proposal ---------- */
function proposalHTML(e) {
  const c = custOf(e.customerId), t = totalsOf(e.lines, e.taxRate);
  const rows = e.lines.map(l => { const p = linePrice(l), q = num(l.qty) || 1;
    return `<tr><td><b>${esc(l.item)}</b>${l.desc ? `<br>${esc(l.desc)}` : ''}</td><td class="n">${esc(l.qty)}</td><td class="n">${money(p / q)}</td><td class="n">${money(p)}</td></tr>`; }).join('');
  return `<div class="paper">
    <div class="ph"><div class="co"><b>${esc(COMPANY.name)}</b>${esc(COMPANY.legal)}<br>${esc(COMPANY.a1)}<br>${esc(COMPANY.a2)}<br>${esc(COMPANY.phone)}<br>${esc(COMPANY.email)}</div>
      <img src="logo.png" alt="Zarch Electric"></div>
    <div class="two"><div><h1>PROPOSAL</h1></div><div class="meta"><b>${esc(e.number)}</b><br>${esc(longDate(e.created))}</div></div>
    <div class="two"><div><div class="lab">Prepared for</div><b>${esc(c.name)}</b>${c.company ? '<br>' + esc(c.company) : ''}${c.address ? '<br>' + esc(c.address) : ''}${c.phone ? '<br>' + esc(c.phone) : ''}${c.email ? '<br>' + esc(c.email) : ''}</div>
      ${e.jobName ? `<div class="meta"><div class="lab">Project</div>${esc(e.jobName)}</div>` : ''}</div>
    ${e.scope ? `<div class="lab">Scope of work</div><div class="terms scope">${esc(e.scope)}</div>` : ''}
    <table><thead><tr><th>Description</th><th class="n">Qty</th><th class="n">Unit price</th><th class="n">Amount</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="sum"><div><span>Subtotal</span><span>${money(t.price)}</span></div>${t.tax ? `<div><span>Sales tax (${esc(e.taxRate)}%)</span><span>${money(t.tax)}</span></div>` : ''}<div class="tot"><span>Total</span><span>${money(t.total)}</span></div></div>
    ${e.terms ? `<div class="lab mt14">Terms</div><div class="terms">${esc(e.terms)}</div>` : ''}
    <div class="sig"><div>Accepted by (signature)</div><div>Date</div></div></div>`;
}
function renderProposal() {
  const e = db.estimates.find(x => x.id === est.viewId); if (!e) { est.mode = 'list'; return render(); }
  view.innerHTML = `<div class="row between noprint"><h2>${esc(e.number)}</h2><button class="btn sm ghost" data-action="pback">Back</button></div>
    ${proposalHTML(e)}
    <div class="btns noprint"><button class="btn" data-action="print">Print / Save as PDF</button><button class="btn" data-action="email">Email</button></div>
    <p class="mute noprint">To send it as a PDF: tap Print / Save as PDF, save the file, then attach it to the email. The Email button opens a ready-to-send message to the customer with the summary.</p>`;
}
function emailEstimate(e) {
  const c = custOf(e.customerId), t = totalsOf(e.lines, e.taxRate);
  const body = [`Hello ${c.name || ''},`, '', `Please find our proposal ${e.number}${e.jobName ? ' for ' + e.jobName : ''}.`, '',
    ...e.lines.map(l => `- ${l.item}${l.desc ? ' (' + l.desc + ')' : ''}: ${money(linePrice(l))}`), '', `Total: ${money(t.total)}`, '', e.terms || '', '',
    'Thank you,', COMPANY.name, COMPANY.phone, COMPANY.email].join('\n');
  const a = document.createElement('a');
  a.href = `mailto:${encodeURIComponent(c.email || '')}?subject=${encodeURIComponent(`Proposal ${e.number} - ${COMPANY.name}`)}&body=${encodeURIComponent(body)}`;
  a.click();
  log('estimate', `Opened email for ${e.number} to ${c.name}`); persist();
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
  return rows.filter(r => r.some(x => x.trim()));
}
function importCSV(text, kind) {
  const rows = parseCSV(text.replace(/^\uFEFF/, ''));
  const key = kind === 'cust' ? 'name' : 'item';
  if (rows.length < 2) return toast('That file has no rows');
  const h = rows[0].map(x => x.trim().toLowerCase()), ix = k => h.indexOf(k);
  if (ix(key) < 0) return toast(`CSV needs a "${key}" column`);
  const g = (r, k) => (ix(k) < 0 ? '' : (r[ix(k)] || '').trim());
  let added = 0, updated = 0;
  rows.slice(1).forEach(r => {
    const name = g(r, key); if (!name) return;
    if (kind === 'cust') {
      if (db.customers.some(c => c.name.toLowerCase() === name.toLowerCase())) return;
      db.customers.push({ id: uid(), name, company: g(r, 'company'), phone: g(r, 'phone'), email: g(r, 'email'), address: g(r, 'address') }); added++;
    } else {
      const rec = { item: name, desc: g(r, 'description'), unit: g(r, 'unit'), cost: g(r, 'cost').replace(/[$,]/g, ''), markup: g(r, 'markup'), supplier: g(r, 'supplier'), quote: g(r, 'quote'), valid: g(r, 'valid_until') };
      const ex = db.catalog.find(c => c.item.toLowerCase() === name.toLowerCase() && (c.supplier || '').toLowerCase() === rec.supplier.toLowerCase());
      if (ex) { Object.assign(ex, rec); updated++; } else { db.catalog.push({ id: uid(), ...rec }); added++; }
    }
  });
  const label = kind === 'cust' ? 'customers' : 'catalog items';
  if (added || updated) log(kind === 'cust' ? 'customer' : 'catalog', `Imported ${added} ${label}${updated ? `, updated ${updated}` : ''}`);
  persist(); toast(`Imported ${added} ${label}${updated ? `, updated ${updated}` : ''}`); render();
}
function readFile(input, cb) {
  const f = input.files && input.files[0]; if (!f) return;
  const rd = new FileReader(); rd.onload = () => cb(String(rd.result)); rd.readAsText(f); input.value = '';
}

/* ---------- events ---------- */
document.addEventListener('click', ev => {
  const nav = ev.target.closest('#tabs button'); if (nav) return setTab(nav.dataset.tab);
  const el = ev.target.closest('[data-action]'); if (!el) return;
  const a = el.dataset.action, d = est.draft;
  switch (a) {
    case 'setuser': { const v = ($('#who').value || '').trim(); if (!v) return toast('Enter your name');
      user = v; localStorage.setItem('zarch.user', v); toast('Saved'); return render(); }
    case 'newest': est = { sub: 'estimates', mode: 'edit', draft: newDraft(), viewId: null, picker: false }; return setTab('estimates');
    case 'sub': est.sub = el.dataset.s; cat = { mode: 'list', draft: null }; return render();
    case 'open': { const e = db.estimates.find(x => x.id === el.dataset.id); if (!e) return;
      est = { sub: 'estimates', mode: 'edit', viewId: null, picker: false, draft: { id: e.id, number: e.number, customerId: e.customerId, newCust: null, jobName: e.jobName, scope: e.scope || '', terms: e.terms == null ? DEFAULT_TERMS : e.terms, taxRate: e.taxRate || '0', defMarkup: '20', lines: e.lines.map(l => ({ ...l })) } }; return render(); }
    case 'back': est.mode = 'list'; est.draft = null; return render();
    case 'additem': d.lines.push(blankLine(num(d.defMarkup))); renderEditor(); { const ins = view.querySelectorAll('[data-f="item"]'); ins[ins.length - 1].focus(); } return;
    case 'rmline': if (d.lines.length > 1) d.lines.splice(+el.dataset.i, 1); else d.lines[0] = blankLine(num(d.defMarkup)); return renderEditor();
    case 'tocat': { const l = d.lines[+el.dataset.i]; if (!l.item.trim() || !num(l.cost)) return toast('Needs an item name and unit cost');
      const ex = db.catalog.find(c => c.item.toLowerCase() === l.item.trim().toLowerCase() && !c.supplier);
      const rec = { item: l.item.trim(), desc: l.desc.trim(), unit: '', cost: String(num(l.cost)), markup: l.markup, supplier: '', quote: '', valid: '' };
      if (ex) Object.assign(ex, rec); else db.catalog.push({ id: uid(), ...rec });
      log('catalog', `${ex ? 'Updated' : 'Added'} catalog item ${rec.item} - ${money(num(l.cost))}`); persist(); return toast('Saved to catalog'); }
    case 'picker': est.picker = true; return renderEditor();
    case 'closepicker': est.picker = false; return renderEditor();
    case 'pick': { const c = db.catalog.find(x => x.id === el.dataset.id); if (!c) return;
      const l = { item: c.item, desc: c.desc, qty: '1', cost: c.cost, markup: c.markup !== '' && c.markup != null ? String(c.markup) : d.defMarkup };
      if (d.lines.length === 1 && !d.lines[0].item.trim() && !num(d.lines[0].cost)) d.lines[0] = l; else d.lines.push(l);
      toast(expired(c) ? 'Added. Note: this price quote has expired' : 'Added ' + c.item); return; }
    case 'save': { const e = saveEstimate(); if (e) { toast('Saved ' + e.number); est.mode = 'list'; est.draft = null; render(); } return; }
    case 'saveview': { const e = saveEstimate(); if (e) { est.viewId = e.id; est.mode = 'proposal'; render(); window.scrollTo(0, 0); } return; }
    case 'pback': est.mode = est.draft ? 'edit' : 'list'; return render();
    case 'print': return window.print();
    case 'email': return emailEstimate(db.estimates.find(x => x.id === est.viewId));
    case 'delete': {
      if (!confirm('Delete this estimate?')) return;
      const e = db.estimates.find(x => x.id === d.id);
      db.estimates = db.estimates.filter(x => x.id !== d.id);
      if (e) log('estimate', `Deleted estimate ${e.number}`);
      persist(); est.mode = 'list'; est.draft = null; toast('Deleted'); return render(); }
    case 'catnew': cat = { mode: 'edit', draft: newCat() }; return render();
    case 'catedit': { const c = db.catalog.find(x => x.id === el.dataset.id); if (!c) return; cat = { mode: 'edit', draft: { ...newCat(), ...c, markup: c.markup == null ? '' : String(c.markup) } }; return render(); }
    case 'catback': cat = { mode: 'list', draft: null }; return render();
    case 'catsave': { const x = cat.draft; if (!x.item.trim()) return toast('Enter an item name'); if (!num(x.cost) && x.cost !== '0') return toast('Enter the unit cost');
      const rec = { item: x.item.trim(), desc: x.desc.trim(), unit: x.unit.trim(), cost: String(num(x.cost)), markup: x.markup.trim(), supplier: x.supplier.trim(), quote: x.quote.trim(), valid: x.valid };
      if (x.id) Object.assign(db.catalog.find(c => c.id === x.id), rec); else db.catalog.push({ id: uid(), ...rec });
      log('catalog', `${x.id ? 'Updated' : 'Added'} catalog item ${rec.item} - ${money(num(rec.cost))}`); persist(); cat = { mode: 'list', draft: null }; toast('Saved'); return render(); }
    case 'catdelete': { if (!confirm('Delete this catalog item?')) return; db.catalog = db.catalog.filter(c => c.id !== cat.draft.id); persist(); cat = { mode: 'list', draft: null }; toast('Deleted'); return render(); }
    case 'import-cust': return $('#csvfile').click();
    case 'import-cat': return $('#catfile').click();
    case 'restore': return $('#bakfile').click();
    case 'backup': {
      const url = URL.createObjectURL(new Blob([JSON.stringify(db)], { type: 'application/json' }));
      const l = document.createElement('a'); l.href = url; l.download = `zarch-backup-${todayISO()}.json`; l.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000); return; }
  }
});

view.addEventListener('input', ev => {
  const t = ev.target;
  if (t.dataset.q) { const box = $('#catlist'); if (box) box.innerHTML = catRowsHTML(t.value, t.dataset.q === 'pick' ? 'pick' : 'catedit'); return; }
  if (t.dataset.k && cat.draft) { cat.draft[t.dataset.k] = t.value; return; }
  const d = est.draft; if (!d || tab !== 'estimates') return;
  if (t.dataset.c) { d.newCust = d.newCust || {}; d.newCust[t.dataset.c] = t.value; return; }
  const f = t.dataset.f; if (!f) return;
  if (t.dataset.i !== undefined) {
    const i = +t.dataset.i; d.lines[i][f] = t.value;
    const p = $('#p-' + i); if (p) p.value = linePrice(d.lines[i]).toFixed(2);
    $('#totals').innerHTML = editorTotalsHTML(d);
  } else if (f !== 'customerId') { d[f] = t.value; if (f === 'taxRate') $('#totals').innerHTML = editorTotalsHTML(d); }
});
view.addEventListener('change', ev => {
  const t = ev.target, d = est.draft;
  if (t.id === 'csvfile') return readFile(t, x => importCSV(x, 'cust'));
  if (t.id === 'catfile') return readFile(t, x => importCSV(x, 'cat'));
  if (t.id === 'bakfile') return readFile(t, txt => {
    try { const n = JSON.parse(txt); if (n.v !== 1 || !Array.isArray(n.estimates)) throw 0;
      if (!confirm('Replace everything on this device with the backup?')) return;
      n.catalog = n.catalog || []; n.seq = n.seq || { est: 1004 }; db = n; persist(); toast('Backup restored'); render(); } catch { toast('That is not a valid backup file'); } });
  if (d && t.dataset.f === 'customerId') { d.customerId = t.value; if (t.value === '__new' && !d.newCust) d.newCust = {}; renderEditor(); }
});

/* ---------- splash: lightning across the whole screen ---------- */
function splash() {
  const sp = $('#splash'), cv = $('#arc'), img = $('.mark img');
  const done = () => { sp.classList.add('hide'); setTimeout(() => sp.remove(), 700); };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setTimeout(done, 900);
  const ctx = cv.getContext('2d'); let W = 0, H = 0;
  const size = () => { const dpr = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size(); addEventListener('resize', size);
  const spark = () => { const r = img.getBoundingClientRect(); return [r.left + .496 * r.width, r.top + .356 * r.height]; };
  const stroke = (pts, w, hot) => {
    ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(60,170,255,${.22 * hot})`; ctx.lineWidth = w * 6; ctx.stroke();
    ctx.strokeStyle = `rgba(130,225,255,${.7 * hot})`; ctx.lineWidth = w * 2.4; ctx.stroke();
    ctx.strokeStyle = `rgba(255,255,255,${hot})`; ctx.lineWidth = w; ctx.stroke();
  };
  const bolt = (x0, y0, x1, y1, jit, w, depth, hot) => {
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len, n = Math.max(6, len / 26 | 0);
    const pts = [[x0, y0]];
    for (let i = 1; i < n; i++) { const o = (Math.random() - .5) * jit; pts.push([x0 + dx * i / n + nx * o, y0 + dy * i / n + ny * o]); }
    pts.push([x1, y1]); stroke(pts, w, hot);
    if (depth > 0) for (let i = 2; i < n - 1; i += 2) if (Math.random() < .5) {
      const ang = Math.atan2(dy, dx) + (Math.random() < .5 ? -1 : 1) * (.4 + Math.random() * .8), L = len * (.18 + Math.random() * .25);
      bolt(pts[i][0], pts[i][1], pts[i][0] + Math.cos(ang) * L, pts[i][1] + Math.sin(ang) * L, jit * .7, w * .65, depth - 1, hot * .85);
    }
  };
  let parts = [], last = 0, t0 = 0;
  const go = () => {
    t0 = performance.now();
    (function frame(now) {
      const t = now - t0;
      if (t > 3300) { ctx.clearRect(0, 0, W, H); return done(); }
      if (now - last > 55) {
        last = now; ctx.clearRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'lighter';
        const [x, y] = spark(), k = Math.min(1, t / 900), big = t > 2300 && t < 2700;
        const R = Math.max(W, H);
        const g = ctx.createRadialGradient(x, y, 0, x, y, R * (.12 + .1 * k));
        g.addColorStop(0, `rgba(255,245,210,${.7 * k})`); g.addColorStop(.4, `rgba(80,190,255,${.25 * k})`); g.addColorStop(1, 'rgba(40,120,255,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        const n = 3 + Math.round(4 * k) + (big ? 4 : 0);
        for (let i = 0; i < n; i++) {
          let tx, ty; const r = Math.random();
          if (r < .5) { const a = Math.random() * 6.283, d = R * (.35 + Math.random() * .5); tx = x + Math.cos(a) * d; ty = y + Math.sin(a) * d; }
          else if (r < .8) { tx = Math.random() < .5 ? 0 : W; ty = Math.random() * H; }
          else { tx = Math.random() * W; ty = Math.random() < .5 ? 0 : H; }
          bolt(x, y, tx, ty, R * .09, 1.2 + Math.random() * .8, 2, .55 + .45 * k);
        }
        // arcs hugging the Z itself
        const r = img.getBoundingClientRect();
        [[.74, .02], [.74, .13], [.23, .68], [.74, .6]].forEach(([ex, ey]) => { if (Math.random() < .6) bolt(x, y, r.left + ex * r.width, r.top + ey * r.height, r.width * .05, 1.2, 1, k); });
        for (let i = 0; i < 4 + (big ? 14 : 0); i++) { const a = Math.random() * 6.283, s = 120 + Math.random() * 360; parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, life: .5 + Math.random() * .5 }); }
        parts = parts.filter(p => (p.life -= .055) > 0);
        ctx.fillStyle = '#bfefff';
        parts.forEach(p => { p.x += p.vx * .055; p.y += p.vy * .055; p.vy += 260 * .055; ctx.globalAlpha = Math.min(1, p.life * 2); ctx.fillRect(p.x, p.y, 2.2, 2.2); });
        ctx.globalAlpha = 1;
        const flash = big ? .35 : (Math.random() < .07 * k ? .12 : 0);
        if (flash) { ctx.fillStyle = `rgba(170,225,255,${flash})`; ctx.fillRect(0, 0, W, H); }
        ctx.globalCompositeOperation = 'source-over';
      }
      requestAnimationFrame(frame);
    })(performance.now());
  };
  if (img.complete) go(); else { img.addEventListener('load', go); setTimeout(done, 4000); }
}

/* ---------- start ---------- */
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
splash();
render();
})();
