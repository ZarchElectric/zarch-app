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
const BUILD = '2026-12-19 w';
const COMPANY = { name: 'Zarch Electric', legal: 'Zarch Electrical Contractors LLC', a1: '660 Cottonmouth Drive', a2: 'Osteen, FL 32764', phone: '(407) 505-8895', email: 'admin@zarchelectric.com' };
const DEFAULT_TERMS = 'This proposal is valid for 30 days from the date above.\nPrices are based on the scope described. Changes to the scope may change the price.';

/* ---------- storage (swap this adapter for Google Drive in a later stage) ---------- */
const blank = () => ({ v: 1, customers: [], estimates: [], catalog: [], jobs: [], invoices: [], activity: [], settings: { matTax: '7' }, deleted: [], settingsU: 0, pos: [], costs: [], mailSeen: [], seq: { est: 1004, job: 1000, inv: 1015, po: 380 } });
const migrate = d => { d.pos = d.pos || []; d.costs = d.costs || []; d.mailSeen = d.mailSeen || []; d.deleted = d.deleted || []; d.settingsU = d.settingsU || 0; d.customers = d.customers || []; d.estimates = d.estimates || []; d.activity = d.activity || []; d.settings = d.settings || {}; if (d.settings.matTax == null) d.settings.matTax = '7'; d.catalog = d.catalog || []; d.jobs = d.jobs || []; d.invoices = d.invoices || []; d.seq = d.seq || {}; d.seq.est = Math.max(d.seq.est || 0, 1004); d.seq.job = Math.max(d.seq.job || 0, 1000); d.seq.inv = Math.max(d.seq.inv || 0, 1015); d.seq.po = Math.max(d.seq.po || 0, 380); return d; };
const Store = {
  load() {
    try {
      const d = JSON.parse(localStorage.getItem('zarch.db'));
      if (!d || d.v !== 1) return blank();
      return migrate(d);
    } catch { return blank(); }
  },
  save(d) { localStorage.setItem('zarch.db', JSON.stringify(d)); }
};
let db = Store.load();
let user = (localStorage.getItem('zarch.user') || '').trim();

/* ---------- shared sync through Google Drive (one JSON file, merged record by record) ---------- */
const CLIENT_ID = '345504503250-qlmjkbledbp9urcsjiftkcq44gonlij6.apps.googleusercontent.com';
const GSCOPE = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send';
const DRIVE_FILE = 'zarch-data.json', COLS = ['customers', 'estimates', 'catalog', 'jobs', 'invoices', 'pos', 'costs'];
const hsh = x => { let h = 5381; for (let i = 0; i < x.length; i++) h = ((h << 5) + h + x.charCodeAt(i)) | 0; return h; };
const noU = r => { const o = { ...r }; delete o._u; return o; };
let snap = {}; try { snap = JSON.parse(localStorage.getItem('zarch.snap')) || {}; } catch {}
const rebase = d => { snap = {}; COLS.forEach(c => d[c].forEach(r => { if (r.id) snap[r.id] = hsh(JSON.stringify(noU(r))); })); snap._settings = hsh(JSON.stringify(d.settings)); localStorage.setItem('zarch.snap', JSON.stringify(snap)); };
function stamp(d) {                                  // mark changed records, remember deletions
  const now = Date.now(), seen = {};
  COLS.forEach(c => d[c].forEach(r => { if (!r.id) return; seen[r.id] = 1; const h = hsh(JSON.stringify(noU(r))); if (snap[r.id] !== h) { r._u = now; snap[r.id] = h; } }));
  for (const id in snap) if (id !== '_settings' && !seen[id]) { d.deleted.push({ id, t: now }); delete snap[id]; }
  const sh = hsh(JSON.stringify(d.settings)); if (snap._settings !== sh) { d.settingsU = now; snap._settings = sh; }
  d.deleted = d.deleted.filter(x => x.t > now - 90 * 864e5);
  localStorage.setItem('zarch.snap', JSON.stringify(snap));
}
function merge(a, b) {                               // a = this phone, b = Drive copy; newest change per record wins
  const out = JSON.parse(JSON.stringify(a)), dels = new Map();
  [...(a.deleted || []), ...(b.deleted || [])].forEach(x => { const p = dels.get(x.id); if (!p || x.t > p.t) dels.set(x.id, x); });
  COLS.forEach(c => {
    const m = new Map(); (a[c] || []).forEach(r => m.set(r.id, r));
    (b[c] || []).forEach(r => { const p = m.get(r.id); if (!p || (r._u || 0) > (p._u || 0)) m.set(r.id, r); });
    out[c] = [...m.values()].filter(r => { const x = dels.get(r.id); return !(x && x.t >= (r._u || 0)); });
  });
  const am = new Map(); [...(a.activity || []), ...(b.activity || [])].forEach(x => am.set(x.id, x));
  out.activity = [...am.values()].sort((x, y) => x.ts - y.ts).slice(-500);
  out.seq = {}; ['est', 'job', 'inv', 'po'].forEach(k => out.seq[k] = Math.max((a.seq || {})[k] || 0, (b.seq || {})[k] || 0));
  if ((b.settingsU || 0) > (a.settingsU || 0)) { out.settings = b.settings; out.settingsU = b.settingsU; }
  out.deleted = [...dels.values()];
  out.mailSeen = [...new Set([...(a.mailSeen || []), ...(b.mailSeen || [])])].slice(-600);
  return migrate(out);
}
let tok = null, tokExp = 0, tc = null, syncing = false, again = false, syncTimer = 0, dirtyView = false, syncState = 'off', lastSync = 0;
try { const t = JSON.parse(localStorage.getItem('zarch.tok')); if (t && t.exp > Date.now() && t.sc === 3) { tok = t.v; tokExp = t.exp; } } catch {}
const wantDrive = () => localStorage.getItem('zarch.drive') === '1';
const loadGIS = () => window.google && google.accounts && google.accounts.oauth2 ? Promise.resolve() :
  new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = res; s.onerror = () => rej(new Error('gis')); document.head.appendChild(s); });
function getToken() {
  return loadGIS().then(() => new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error('auth')), 20000);
    tc = tc || google.accounts.oauth2.initTokenClient({ client_id: CLIENT_ID, scope: GSCOPE, hint: COMPANY.email, callback: () => {} });
    tc.callback = r => { clearTimeout(to); if (r.error) return rej(new Error('auth')); tok = r.access_token; tokExp = Date.now() + (r.expires_in - 120) * 1000; localStorage.setItem('zarch.tok', JSON.stringify({ v: tok, exp: tokExp, sc: 3 })); try { if (google.accounts.oauth2.hasGrantedAllScopes(r, ...GSCOPE.split(' '))) localStorage.setItem('zarch.scope', '3'); } catch { } res(tok); };
    tc.error_callback = () => { clearTimeout(to); rej(new Error('auth')); };
    tc.requestAccessToken({ prompt: localStorage.getItem('zarch.scope') === '3' ? '' : 'consent' });
  }));
}
async function gfetch(url, opt = {}) {
  const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + tok } });
  if (r.status === 401 || r.status === 403) { tok = null; localStorage.removeItem('zarch.tok'); throw new Error('auth'); }
  if (!r.ok) throw new Error('drive' + r.status);
  return r;
}
const GAPI = 'https://www.googleapis.com/drive/v3/files', GUP = 'https://www.googleapis.com/upload/drive/v3/files';
async function findFile() { const j = await (await gfetch(`${GAPI}?q=${encodeURIComponent(`name='${DRIVE_FILE}' and trashed=false`)}&orderBy=createdTime&fields=files(id)`)).json(); return j.files && j.files[0] ? j.files[0].id : ''; }
async function driveRead(fid) { const r = await gfetch(`${GAPI}/${fid}?alt=media`); try { return await r.json(); } catch { return null; } }
async function createFile(data) {
  const b = 'zb' + Date.now();
  const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: DRIVE_FILE, mimeType: 'application/json' })}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${data}\r\n--${b}--`;
  return (await (await gfetch(`${GUP}?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body })).json()).id;
}
const putFile = (fid, data) => gfetch(`${GUP}/${fid}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: data });

/* ---------- emailed receipts: subjects with JOB-#### or PO-#### are filed as costs to review ---------- */
let mailMsg = '', mailBusy = false, photoDirty = false, lastPhoto = 0, photoBusy = false;
async function gm(url) {
  const r = await fetch(url, { headers: { Authorization: 'Bearer ' + tok } });
  if (r.status === 401) { tok = null; localStorage.removeItem('zarch.tok'); throw new Error('auth'); }
  if (!r.ok) { let m = ''; try { m = (await r.json()).error.message || ''; } catch { } const e = new Error('mail' + r.status); e.detail = m; throw e; }
  return r.json();
}
const b64 = x => { const bin = atob(x.replace(/-/g, '+').replace(/_/g, '/')), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new TextDecoder().decode(u); };
function mailText(p, out = { plain: '', html: '', files: [] }) {
  if (p.filename) out.files.push(p.filename);
  if (p.body && p.body.data) { if (p.mimeType === 'text/plain') out.plain += b64(p.body.data) + '\n'; else if (p.mimeType === 'text/html') out.html += b64(p.body.data) + '\n'; }
  (p.parts || []).forEach(x => mailText(x, out)); return out;
}
function findAmount(t) {
  const re = /(?:grand\s*total|amount\s*(?:due|paid)|order\s*total|total\s*(?:due|paid|amount)?)[^\d]{0,30}?\$?\s*([\d,]+\.\d{2})/gi; let m, best = 0;
  while ((m = re.exec(t))) { const v = parseFloat(m[1].replace(/,/g, '')); if (v > best) best = v; }
  return best ? best.toFixed(2) : '';
}
const isoOf = d => { const x = new Date(d); if (isNaN(x)) return todayISO(); const p = n => String(n).padStart(2, '0'); return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`; };
async function checkMail(manual) {
  if (mailBusy) return; if (!wantDrive() || !tok) { if (manual) toast('Connect Google Drive first'); return; }
  mailBusy = true; mailMsg = 'Checking email...'; refreshAcc();
  try {
    const list = await gm('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=50&q=' + encodeURIComponent('newer_than:30d (subject:JOB OR subject:PO)'));
    let n = 0, seen = 0;
    for (const m of (list.messages || [])) {
      if (db.mailSeen.includes(m.id)) continue;
      const msg = await gm(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=full`);
      db.mailSeen.push(m.id); seen++;
      const hd = k => ((msg.payload.headers || []).find(h => h.name.toLowerCase() === k) || {}).value || '';
      const subj = hd('subject'), mt = subj.match(/\b(JOB|PO)[-\s]?(\d{3,5})\b/i); if (!mt) continue;
      const code = +mt[2], isJob = mt[1].toUpperCase() === 'JOB';
      const job = isJob ? db.jobs.find(j => +j.number.replace(/\D/g, '') === code) : null, po = !isJob ? db.pos.find(p => +p.number.replace(/\D/g, '') === code) : null;
      const tx = mailText(msg.payload), body = tx.plain || tx.html.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
      const amt = findAmount(subj + '\n' + body), from = hd('from'), vendor = (from.match(/^\s*"?([^"<]+?)"?\s*</) || [])[1] || (from.match(/@([\w.-]+)/) || [])[1] || from;
      db.costs.push({ id: 'm' + m.id, date: isoOf(hd('date')), vendor: vendor.trim(), amount: amt, jobId: job ? job.id : (po ? po.jobId || '' : ''), poId: po ? po.id : '', note: 'Email: ' + subj.slice(0, 120) + (tx.files.length ? ' (attached: ' + tx.files.slice(0, 3).join(', ') + ')' : '') + (!job && !po ? ' - number not found, pick the job' : ''), source: 'email', status: 'review', overhead: false });
      log('receipt', `Emailed receipt filed from ${vendor.trim()}${amt ? ' - ' + money(amt) : ''} (${mt[1].toUpperCase()}-${mt[2]}), needs review`); n++;
    }
    db.mailSeen = db.mailSeen.slice(-600);
    localStorage.setItem('zarch.mailchk', String(Date.now()));
    if (seen) persist();
    mailMsg = `Email checked ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. ${n ? n + ' new receipt' + (n > 1 ? 's' : '') + ' to review.' : 'Nothing new.'}`;
    if (manual) toast(n ? `${n} new receipt${n > 1 ? 's' : ''} to review` : 'No new receipts');
  } catch (e) {
    mailMsg = e.message === 'auth' ? 'Sign in again (tap the badge at the top).' : e.message === 'mail403' && /not been used|disabled|accessNotConfigured/i.test(e.detail || '') ? 'The Gmail API is not turned on in Google Cloud yet.' : (e.message === 'mail403' || e.message === 'mail401') ? 'Email access is not allowed yet. Tap "Allow email access".' : 'Could not check email right now.';
  }
  mailBusy = false; refreshAcc();
}

/* ---------- job photos shared through Drive ---------- */
async function syncPhotos() {
  if (photoBusy || !tok) return; photoBusy = true; photoDirty = false;
  try {
    const q = encodeURIComponent("name contains 'zphoto-' and trashed=false");
    const remote = (await (await gfetch(`${GAPI}?q=${q}&pageSize=1000&fields=files(id,name,description)`)).json()).files || [];
    const rm = new Map(remote.map(f => [f.name.replace(/^zphoto-|\.jpg$/g, ''), f]));
    const dead = new Set(db.deleted.map(x => x.id)), local = await PH.all(), lm = new Set(local.map(p => p.id));
    let got = 0;
    for (const p of local) {
      if (dead.has(p.id)) { await PH.del(p.id); const f = rm.get(p.id); if (f) await gfetch(`${GAPI}/${f.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' }); continue; }
      if (rm.has(p.id)) continue;
      const b = 'zp' + Date.now(), head = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: `zphoto-${p.id}.jpg`, mimeType: 'image/jpeg', description: JSON.stringify({ j: p.jobId, n: p.note || '', u: p.user || '', t: p.ts }) })}\r\n--${b}\r\nContent-Type: image/jpeg\r\n\r\n`;
      await gfetch(`${GUP}?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body: new Blob([head, p.blob, `\r\n--${b}--`]) });
    }
    for (const [id, f] of rm) {
      if (lm.has(id) || dead.has(id)) continue;
      let meta = {}; try { meta = JSON.parse(f.description || '{}'); } catch { }
      const blob = await (await gfetch(`${GAPI}/${f.id}?alt=media`)).blob();
      await PH.put({ id, jobId: meta.j || '', blob, note: meta.n || '', user: meta.u || '', ts: meta.t || Date.now() }); got++;
    }
    lastPhoto = Date.now();
    if (got && tab === 'jobs' && jb.mode === 'detail') loadGallery(jb.id);
  } catch { }
  photoBusy = false;
}
const editing = () => !!(est.draft || inv.draft || jb.draft || cat.draft) || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '');
function setSync(st) { syncState = st; const el = $('#syncst'); if (!el) return; el.className = 'sync ' + st; el.textContent = syncLabel(); const s2 = $('#syncline'); if (s2) s2.textContent = syncLabel(true); }
function syncLabel(long) {
  const hm = lastSync ? new Date(lastSync).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  return { off: long ? 'Not connected. Data is on this phone only.' : 'Connect', busy: 'Syncing...', ok: long ? `Shared and up to date (${hm})` : 'Synced', auth: long ? 'Needs sign-in. Tap Connect or the badge at the top.' : 'Tap to sign in', err: long ? 'No connection. Will retry.' : 'Offline' }[syncState];
}
async function sync() {
  if (!wantDrive()) return setSync('off');
  if (navigator.onLine === false) return setSync('err');
  if (syncing) { again = true; return; }
  syncing = true; setSync('busy');
  try {
    if (!tok || Date.now() > tokExp) { tok = null; await getToken(); }
    if (dirtyView && !editing()) { dirtyView = false; render(); }
    let fid = localStorage.getItem('zarch.fid') || '', remote = null;
    if (fid) { try { remote = await driveRead(fid); } catch (e) { if (e.message === 'auth') throw e; fid = ''; } }
    if (!fid) { fid = await findFile(); if (fid) remote = await driveRead(fid); }
    if (!fid) { fid = await createFile(JSON.stringify(db)); localStorage.setItem('zarch.fid', fid); }
    else {
      localStorage.setItem('zarch.fid', fid);
      if (!remote || remote.v !== 1) await putFile(fid, JSON.stringify(db));
      else {
        const merged = merge(db, remote), ms = JSON.stringify(merged);
        const localChanged = ms !== JSON.stringify(db), remoteChanged = ms !== JSON.stringify(remote);
        db = merged; rebase(db); Store.save(db);
        if (remoteChanged) await putFile(fid, ms);
        if (localChanged) { if (editing()) dirtyView = true; else render(); }
      }
    }
    lastSync = Date.now(); setSync('ok');
    if (Date.now() - (+localStorage.getItem('zarch.mailchk') || 0) > 6 * 36e5) checkMail();
    if (photoDirty || Date.now() - lastPhoto > 90000) syncPhotos();
  } catch (e) { setSync(e.message === 'auth' || e.message === 'gis' ? 'auth' : 'err'); }
  finally { syncing = false; if (again) { again = false; setTimeout(sync, 400); } }
}
async function connectDrive() {
  try { await getToken(); localStorage.setItem('zarch.drive', '1'); toast('Connected to Google Drive'); } catch { toast('Google sign-in was not completed'); return setSync('auth'); }
  sync();
}
const syncTap = () => (!wantDrive() || !tok || Date.now() > tokExp) ? connectDrive() : sync();
const persist = () => { stamp(db); Store.save(db); if (wantDrive()) { clearTimeout(syncTimer); syncTimer = setTimeout(sync, 2000); } };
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
const lineCost = l => r2(num(l.qty) * num(l.cost) * (1 + num(l.taxPct) / 100));   // material sales tax is part of your cost
const linePrice = l => r2(lineCost(l) * (1 + num(l.markup) / 100));
const lineTax = l => r2(num(l.qty) * num(l.cost) * num(l.taxPct) / 100);
const totalsOf = (lines, taxRate) => {
  const cost = r2(lines.reduce((s, l) => s + lineCost(l), 0));
  const price = r2(lines.reduce((s, l) => s + linePrice(l), 0));
  const tax = r2(price * num(taxRate) / 100);
  const matTax = r2(lines.reduce((s, l) => s + lineTax(l), 0));
  return { cost, price, tax, matTax, total: r2(price + tax), profit: r2(price - cost), margin: price ? ((price - cost) / price) * 100 : 0 };
};
const blankLine = mk => ({ item: '', desc: '', qty: '1', cost: '', markup: String(mk), taxPct: String(db.settings.matTax) });
const newDraft = () => ({ id: null, number: null, customerId: '', newCust: null, jobName: '', scope: '', terms: DEFAULT_TERMS, taxRate: '0', defMarkup: '20', lines: [blankLine(20)] });

/* ---------- app state ---------- */
let tab = 'summary';
let est = { sub: 'estimates', mode: 'list', draft: null, viewId: null, picker: false };
let cat = { mode: 'list', draft: null };
let jb = { mode: 'list', id: null, draft: null };
let inv = { mode: 'list', id: null, draft: null };
const view = $('#view');

function setTab(t) {
  tab = t;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  render(); window.scrollTo(0, 0);
}
function render() {
  try { render0(); } catch (e) { view.innerHTML = `<div class="card warn"><b>Something went wrong:</b> ${esc(e.message)}<br>App version ${BUILD}. Close and reopen the app, then tell Claude this message.</div>`; }
}
function render0() {
  $('#whoami').textContent = user;
  if (!user) return renderWho();
  ({ summary: renderSummary, estimates: renderEstimates, jobs: renderJobs,
     invoices: renderInvoices, bills: renderBills, pl: renderPL, accounting: renderAccounting, settings: renderSettings }[tab])();
  decorate();
}
/* ---------- select several and delete as a group ---------- */
const SELK = { open: 'est', invopen: 'inv', 'accost-open': 'cost', 'acpo-open': 'po', 'bill-open': 'bill', openjob: 'job' };
let sel = { on: false, kind: '', ids: new Set() };
function selKind() {
  if (tab === 'estimates' && est.mode === 'list' && est.sub === 'estimates') return 'est';
  if (tab === 'invoices' && inv.mode === 'list') return 'inv';
  if (tab === 'bills' && bl.mode === 'list') return 'bill';
  if (tab === 'jobs' && jb.mode === 'list' && cv.sub !== 'custs') return 'job';
  if (tab === 'accounting' && ac.mode === 'list') return ac.sub === 'pos' ? 'po' : 'cost';
  return '';
}
function decorate() {
  const k = selKind(); if (!k) { sel.on = false; return; }
  if (sel.kind !== k) sel = { on: false, kind: k, ids: new Set() };
  const cards = [...view.querySelectorAll('.card[data-action]')].filter(c => SELK[c.dataset.action] === k); if (!cards.length) return;
  const n = cards.filter(c => sel.ids.has(c.dataset.id)).length, all = n === cards.length;
  const bar = document.createElement('div'); bar.className = 'selbar';
  bar.innerHTML = sel.on ? `<button class="btn sm ghost" data-action="selall">${all ? 'Clear' : 'Select all'}</button><button class="btn sm danger" data-action="seldel"${n ? '' : ' disabled'}>Delete (${n})</button><button class="btn sm ghost" data-action="seldone">Done</button>` : '<button class="btn sm ghost" data-action="selon">Select</button>';
  cards[0].before(bar);
  if (sel.on && (k === 'cost' || k === 'bill') && n) { const b2 = document.createElement('div'); b2.className = 'selbar'; b2.innerHTML = `<select id="bulkjob">${jobOptions('')}</select><button class="btn sm" data-action="selassign">Assign ${n} to job</button>`; bar.after(b2); }
  cards.forEach(c => { c.dataset.sel = k; if (sel.on) { const on = sel.ids.has(c.dataset.id); c.classList.toggle('selected', on); c.insertAdjacentHTML('afterbegin', `<span class="ck">${on ? '&#9745;' : '&#9744;'}</span>`); } });
}
function removeJobs(ids) {   // returns how many were removed; jobs that were invoiced are kept
  let n = 0, kept = 0;
  [...ids].forEach(id => {
    const j = db.jobs.find(x => x.id === id); if (!j) return;
    if (db.invoices.some(i => i.jobId === id)) { kept++; return; }
    db.costs.forEach(c => { if (c.jobId === id) { c.jobId = ''; c.overhead = false; c.status = 'review'; } });
    db.pos.forEach(p => { if (p.jobId === id) p.jobId = ''; });
    db.estimates.forEach(e => { if (e.jobId === id) e.jobId = ''; });
    (async () => { try { for (const p of (await PH.all()).filter(x => x.jobId === id)) { await PH.del(p.id); db.deleted.push({ id: p.id, t: Date.now() }); } photoDirty = true; persist(); } catch { } })();
    db.jobs = db.jobs.filter(x => x.id !== id); n++;
  });
  return { n, kept };
}
function deleteSelected() {
  const ids = sel.ids, n = ids.size; if (!n) return;
  if (!confirm(`Delete ${n} selected item${n > 1 ? 's' : ''}? This cannot be undone.${sel.kind === 'job' ? ' Costs on these jobs go back to review.' : ''}`)) return;
  let skipped = 0, done = n;
  if (sel.kind === 'job') { const r = removeJobs(ids); if (r.n) log('job', `Deleted ${r.n} job${r.n > 1 ? 's' : ''}`); persist(); sel = { on: false, kind: 'job', ids: new Set() }; toast(r.kept ? `Deleted ${r.n}. ${r.kept} with invoices kept (delete the invoice first).` : `Deleted ${r.n}`); return render(); }
  if (sel.kind === 'cost' || sel.kind === 'bill') { if (sel.kind === 'bill') ids.forEach(deleteBillPhotos); db.costs = db.costs.filter(c => !ids.has(c.id)); }
  else if (sel.kind === 'po') db.pos = db.pos.filter(p => !ids.has(p.id));
  else if (sel.kind === 'inv') db.invoices = db.invoices.filter(i => !ids.has(i.id));
  else if (sel.kind === 'est') { const keep = db.estimates.filter(e => ids.has(e.id) && (e.jobId || db.jobs.some(j => j.estimateId === e.id))); skipped = keep.length; done = n - skipped; db.estimates = db.estimates.filter(e => !ids.has(e.id) || keep.includes(e)); }
  const label = { cost: 'receipts', bill: 'bills', po: 'purchase orders', inv: 'invoices', est: 'estimates' }[sel.kind];
  if (done) log(sel.kind === 'cost' ? 'receipt' : sel.kind, `Deleted ${done} ${label}`);
  persist(); sel = { on: false, kind: sel.kind, ids: new Set() };
  toast(skipped ? `Deleted ${done}. ${skipped} estimate${skipped > 1 ? 's' : ''} with a job kept.` : `Deleted ${done}`); render();
}
function soon(title, what, stage) {
  view.innerHTML = `<h2>${esc(title)}</h2><div class="card soon"><div class="big">Coming in stage ${stage}</div><div class="mute">${esc(what)}</div></div>`;
}
function renderWho() {
  view.innerHTML = `<h2>Welcome</h2><div class="card"><label>Your name (shown next to what you do)</label>
    <input id="who" placeholder="e.g. Cory" autocomplete="name" maxlength="40">
    <div class="btns"><button class="btn" data-action="setuser">Continue</button></div></div>`;
}

function renderSettings() {
  view.innerHTML = `<h2>Settings</h2>
    <div class="card">
      <label>Your name</label>
      <div class="row"><input id="who" value="${esc(user)}" maxlength="40"><button class="btn sm ghost" data-action="setuser">Save</button></div>
      <label>Sales tax on materials (%), added to your cost</label>
      <div class="row"><input id="mattax" inputmode="decimal" value="${esc(db.settings.matTax)}"><button class="btn sm ghost" data-action="savetax">Save</button></div>
      <label>Shared sync (Google Drive)</label>
      <p class="mute" id="syncline">${esc(syncLabel(true))}</p>
      <div class="btns"><button class="btn" data-action="drive">${wantDrive() ? 'Sync now' : 'Connect Google Drive'}</button></div>
      <p class="mute">Everyone signed in sees the same estimates, jobs, invoices, catalog and activity, refreshed about every 25 seconds. Job photos are shared too. Receipts emailed to admin@ with a job or PO number in the subject are checked every 6 hours and filed under Accounting for review. Keep using Backup now and then.</p>
      <div class="btns"><button class="btn ghost" data-action="import-cust">Import customers (CSV)</button></div>
      <div class="btns"><button class="btn ghost" data-action="import-cat">Import price catalog (CSV)</button></div>
      <div class="btns"><button class="btn ghost" data-action="import-job">Import jobs (CSV)</button></div>
      <div class="btns"><button class="btn ghost" data-action="import-inv">Import past invoices (CSV)</button></div>
      <div class="btns"><button class="btn ghost" data-action="import-bills">Import bills to jobs (CSV)</button><button class="btn ghost" data-action="bills-template">Bills template</button></div>
      <div class="btns"><button class="btn ghost" data-action="backup">Download backup</button><button class="btn ghost" data-action="restore">Restore backup</button></div>
      <input type="file" id="csvfile" accept=".csv,text/csv" hidden>
      <input type="file" id="catfile" accept=".csv,text/csv" hidden>
      <input type="file" id="jobfile" accept=".csv,text/csv" hidden>
      <input type="file" id="billfile" accept=".csv,text/csv" hidden>
      <input type="file" id="invfile" accept=".csv,text/csv" hidden>
      <input type="file" id="bakfile" accept=".json,application/json" hidden>
      <p class="mute">App version ${BUILD}</p>

    </div>`;
}


/* ---------- Accounting: costs (receipts) and purchase orders ---------- */
let ac = { sub: 'costs', mode: 'list', draft: null };
const poOf = id => db.pos.find(p => p.id === id) || {};
const poSpent = id => r2(db.costs.filter(c => c.poId === id).reduce((s, c) => s + num(c.amount), 0));
const jobLabel = id => { const j = jobOf(id); return j.number ? `${j.number} ${custName(j.customerId)}${j.name ? ' - ' + j.name : ''}` : 'No job (overhead)'; };
const jobOptions = sel => '<option value="">No job (overhead)</option>' + [...db.jobs].sort((a, b) => b.updated - a.updated).map(j => `<option value="${esc(j.id)}"${j.id === sel ? ' selected' : ''}>${esc(jobLabel(j.id))}</option>`).join('');
const poOptions = sel => '<option value="">No PO</option>' + db.pos.map(p => `<option value="${esc(p.id)}"${p.id === sel ? ' selected' : ''}>${esc(p.number + ' ' + p.vendor)}</option>`).join('');
const refreshAcc = () => { if (tab === 'accounting' && ac.mode === 'list') render(); };
function renderAccounting() {
  if (ac.mode === 'cost') return renderCostForm();
  if (ac.mode === 'po') return renderPOForm();
  const costs = [...db.costs].sort((a, b) => (a.status === 'review' ? 0 : 1) - (b.status === 'review' ? 0 : 1) || (b.date || '').localeCompare(a.date || ''));
  const review = db.costs.filter(c => c.status === 'review');
  const sub = `<div class="seg"><button data-action="acsub" data-s="costs" class="${ac.sub === 'costs' ? 'on' : ''}">Receipts &amp; costs</button><button data-action="acsub" data-s="pos" class="${ac.sub === 'pos' ? 'on' : ''}">Purchase orders</button></div>`;
  if (ac.sub === 'pos') {
    const list = [...db.pos].sort((a, b) => b.created - a.created);
    view.innerHTML = `<h2>Accounting</h2>${sub}<div class="btns nomt"><button class="btn" data-action="acpo-new">+ New PO</button></div>` +
      (list.length ? list.map(p => `<div class="card" data-action="acpo-open" data-id="${esc(p.id)}"><div class="row between"><div><b>${esc(p.number)}</b> <span class="pill">${esc(p.status)}</span></div><div class="big">${money(p.amount)}</div></div><div>${esc(p.vendor)}${p.desc ? ' &middot; ' + esc(p.desc) : ''}</div><div class="mute">${esc(jobLabel(p.jobId))} &middot; receipts ${money(poSpent(p.id))}</div></div>`).join('') : '<div class="card empty">No purchase orders yet.</div>');
    return;
  }
  view.innerHTML = `<h2>Accounting</h2>${sub}
    <div class="card"><div class="mute" id="mailmsg">${esc(mailMsg || (localStorage.getItem('zarch.mailchk') ? 'Email is checked every 6 hours while the app is used.' : 'Email has not been checked yet.'))}</div>
      <div class="btns"><button class="btn sm" data-action="checkmail">Check email now</button><button class="btn sm ghost" data-action="mailallow">Allow email access</button></div></div>
    <div class="btns nomt"><button class="btn" data-action="accost-new">+ Receipt</button><button class="btn ghost" data-action="import-bank">Import bank CSV</button></div>
    <input type="file" id="bankfile" accept=".csv,text/csv" hidden>
    ${review.length ? `<div class="card warn"><b>${review.length} to review.</b> Open each one, pick the job, check the amount and Save.</div>` : ''}` +
    (costs.length ? costs.slice(0, 120).map(c => `<div class="card" data-action="accost-open" data-id="${esc(c.id)}"><div class="row between"><div><b>${esc(c.vendor || 'Unknown vendor')}</b> ${c.status === 'review' ? '<span class="pill warnp">Review</span>' : ''} <span class="pill">${esc(c.source === 'email' ? 'Email' : c.source === 'bank' ? 'Bank' : c.source === 'bill' ? 'Bill' : 'Entered')}</span></div><div class="big">${c.amount ? money(c.amount) : '$?'}</div></div><div>${esc(c.overhead ? 'Overhead' : jobLabel(c.jobId))}${c.poId ? ' &middot; ' + esc(poOf(c.poId).number || '') : ''}</div><div class="mute">${esc(c.date || '')}${c.note ? ' &middot; ' + esc(c.note.slice(0, 80)) : ''}</div></div>`).join('') : '<div class="card empty">No receipts yet. Add one, import your bank file, or email a receipt with the job or PO number in the subject.</div>');
}
function renderCostForm() {
  const d = ac.draft;
  view.innerHTML = `<div class="row between"><h2>${d.id ? 'Receipt' : 'New receipt'}</h2><button class="btn sm ghost" data-action="acback">Back</button></div>
    <div class="card">${d.status === 'review' ? '<p class="mute">Please check this one, then Save to confirm it.</p>' : ''}
      <label>Date</label><input type="date" data-a="date" value="${esc(d.date)}">
      <label>Vendor</label><input data-a="vendor" value="${esc(d.vendor)}" maxlength="80">
      <label>Amount</label><input data-a="amount" inputmode="decimal" value="${esc(d.amount)}" placeholder="0.00">
      <label>Job</label><select data-a="jobId">${jobOptions(d.jobId)}</select>
      <label>Purchase order (optional)</label><select data-a="poId">${poOptions(d.poId)}</select>
      <label class="chk"><input type="checkbox" data-a="overhead"${d.overhead ? ' checked' : ''}> Overhead / not a job cost (fuel, software, meals...)</label>
      <label>Note</label><textarea data-a="note" rows="2" maxlength="300">${esc(d.note)}</textarea></div>
    <div class="btns"><button class="btn" data-action="costsave">Save</button>${d.id ? '<button class="btn danger" data-action="costdel">Delete</button>' : ''}</div>`;
}
function renderPOForm() {
  const d = ac.draft;
  view.innerHTML = `<div class="row between"><h2>${d.id ? esc(d.number) : 'New purchase order'}</h2><button class="btn sm ghost" data-action="acback">Back</button></div>
    <div class="card"><label>Vendor</label><input data-a="vendor" value="${esc(d.vendor)}" maxlength="80">
      <label>Job</label><select data-a="jobId">${jobOptions(d.jobId)}</select>
      <label>What is being ordered</label><textarea data-a="desc" rows="2" maxlength="300">${esc(d.desc)}</textarea>
      <label>PO amount</label><input data-a="amount" inputmode="decimal" value="${esc(d.amount)}" placeholder="0.00">
      <label>Status</label><select data-a="status">${['Open', 'Received', 'Closed'].map(x => `<option${d.status === x ? ' selected' : ''}>${x}</option>`).join('')}</select>
      ${d.id ? `<p class="mute">Receipts so far: ${money(poSpent(d.id))}. Email receipts with ${esc(d.number)} in the subject.</p>` : ''}</div>
    <div class="btns"><button class="btn" data-action="posave">Save</button>${d.id ? '<button class="btn danger" data-action="podel">Delete</button>' : ''}</div>`;
}
function saveCost() {
  const d = ac.draft, amt = num(d.amount); if (amt <= 0) return toast('Enter the amount');
  const po = poOf(d.poId); if (d.poId && !d.jobId && po.jobId) d.jobId = po.jobId;
  const rec = { date: d.date || todayISO(), vendor: (d.vendor || '').trim(), amount: String(r2(amt)), jobId: d.overhead ? '' : (d.jobId || ''), poId: d.poId || '', overhead: !!d.overhead, note: (d.note || '').trim(), status: 'ok' };
  if (d.id) Object.assign(db.costs.find(c => c.id === d.id), rec); else db.costs.push({ id: uid(), source: 'manual', ...rec });
  log('receipt', `${d.id ? 'Confirmed' : 'Added'} receipt ${money(amt)} from ${rec.vendor || 'vendor'}${rec.jobId ? ' for ' + jobOf(rec.jobId).number : ''}`);
  persist(); ac = { sub: 'costs', mode: 'list', draft: null }; toast('Saved'); render();
}
function importBank(text) {
  const rows = parseCSV(text.replace(/^\uFEFF/, '')); if (rows.length < 2) return toast('That file has no rows');
  const h = rows[0].map(x => x.trim().toLowerCase()), ix = f => h.findIndex(x => x.includes(f));
  const iD = ix('date'), iT = ix('description'), iS = ix('spent'); if (iD < 0 || iS < 0) return toast('Bank CSV needs Date and Spent columns');
  let added = 0, skipped = 0;
  rows.slice(1).forEach(r => {
    const amt = num((r[iS] || '').replace(/[$,]/g, '')); if (amt <= 0) return;
    const m = (r[iD] || '').match(/(\d+)\/(\d+)\/(\d+)/); if (!m) return;
    const date = `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`, desc = (iT >= 0 ? (r[iT] || '') : '').trim(), key = `${date}|${desc}|${amt}`;
    if (db.costs.some(c => c.bankKey === key)) return skipped++;
    db.costs.push({ id: uid(), date, vendor: desc.slice(0, 60), amount: String(r2(amt)), jobId: '', poId: '', overhead: false, note: 'Bank', source: 'bank', status: 'review', bankKey: key }); added++;
  });
  if (added) log('receipt', `Imported ${added} bank transactions to review`);
  persist(); toast(`Imported ${added} to review${skipped ? `, ${skipped} already there` : ''}`); ac.sub = 'costs'; render();
}
function importBills(text) {                       // bills from a CSV, each applied to its job (and PO) by number or name
  const rows = parseCSV(text.replace(/^\uFEFF/, '')); if (rows.length < 2) return toast('That file has no rows');
  const h = rows[0].map(x => x.trim().toLowerCase()), ix = k => h.indexOf(k), g = (r, k) => (ix(k) < 0 ? '' : (r[ix(k)] || '').trim());
  if (ix('amount') < 0 || ix('vendor') < 0) return toast('Bills CSV needs vendor and amount columns');
  let ok = 0, rev = 0, dup = 0; const seenK = {};
  rows.slice(1).forEach(r => {
    const amt = num(g(r, 'amount').replace(/[$,]/g, '')); if (amt <= 0) return;
    const jref = g(r, 'job').toLowerCase(), pref = g(r, 'po').toLowerCase();
    const job = jref ? db.jobs.find(j => j.number.toLowerCase() === jref || (j.name || '').toLowerCase() === jref || `${custName(j.customerId)}:${j.name}`.toLowerCase() === jref) : null;
    const po = pref ? db.pos.find(p => p.number.toLowerCase() === pref) : null;
    const jobId = job ? job.id : (po && po.jobId) || '', over = /^(y|yes|true|1|overhead)$/i.test(g(r, 'overhead'));
    const m = g(r, 'date').match(/(\d+)\/(\d+)\/(\d+)|(\d{4})-(\d\d)-(\d\d)/), date = !m ? todayISO() : m[4] ? m[0] : `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    const k0 = `bill|${date}|${g(r, 'vendor').toLowerCase()}|${amt}|${jobId}`, nth = seenK[k0] = (seenK[k0] || 0) + 1, key = k0 + '#' + nth; if (db.costs.some(c => c.bankKey === key)) return dup++;
    const good = jobId || over; good ? ok++ : rev++;
    db.costs.push({ id: uid(), date, vendor: g(r, 'vendor'), amount: String(r2(amt)), jobId: over ? '' : jobId, poId: po ? po.id : '', overhead: over, paid: /^(y|yes|true|1|paid)$/i.test(g(r, 'paid')), note: g(r, 'note') || (good ? 'Imported bill' : 'Imported bill - job not found, pick the job'), source: 'bill', status: good ? 'ok' : 'review', bankKey: key });
  });
  if (ok + rev) log('receipt', `Imported ${ok + rev} bills (${ok} applied to jobs${rev ? `, ${rev} to review` : ''})`);
  persist(); toast(`Applied ${ok}${rev ? `, ${rev} need a job (see Accounts)` : ''}${dup ? `, ${dup} already there` : ''}`); render();
}
function billsTemplate() {
  const csv = 'date,vendor,amount,job,po,overhead,note\n12/15/2026,City Electric Supply,412.38,JOB-1001,PO-0381,,Wire and boxes\n12/16/2026,Home Depot,86.20,226bar01,,,Fittings\n12/17/2026,Shell,64.10,,,yes,Fuel\n';
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'bills-template.csv'; a.click();
}
function importCustomers(text) {                    // QuickBooks customer export: "Parent:Job" rows become jobs, the rest customers
  const rows = parseCSV(text.replace(/^\uFEFF/, '')); if (rows.length < 2) return toast('That file has no rows');
  const h = rows[0].map(x => x.trim().toLowerCase()), ix = k => h.indexOf(k), g = (r, k) => (ix(k) < 0 ? '' : (r[ix(k)] || '').trim());
  if (ix('name') < 0) return toast('CSV needs a "Name" column');
  let added = 0, updated = 0, jobs = 0, skipped = 0;
  const addr = r => g(r, 'address') || [g(r, 'street address').replace(/\s*\n\s*/g, ', '), [g(r, 'city'), [g(r, 'state'), g(r, 'zip')].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', ');
  const find = n => db.customers.find(c => c.name.toLowerCase() === n.toLowerCase());
  rows.slice(1).forEach(r => {
    const name = g(r, 'name'); if (!name || /^zarch electric/i.test(name)) return;
    const ci = name.indexOf(':');
    if (ci > 0) {                                      // sub-customer = a job under its customer
      const parent = find(name.slice(0, ci).trim()), jn = name.slice(ci + 1).trim();
      if (!parent || !jn) return skipped++;
      if (db.jobs.some(j => j.customerId === parent.id && j.name.toLowerCase() === jn.toLowerCase())) return;
      db.jobs.push({ id: uid(), number: 'JOB-' + (++db.seq.job), customerId: parent.id, name: jn, estimateId: '', status: 'Active', created: Date.now(), updated: Date.now() }); return jobs++;
    }
    const rec = { company: g(r, 'company') || g(r, 'company name'), phone: g(r, 'phone'), email: g(r, 'email'), address: addr(r) }, ex = find(name);
    if (ex) { let ch = false; Object.keys(rec).forEach(k => { if (rec[k] && !ex[k]) { ex[k] = rec[k]; ch = true; } }); if (ch) updated++; }
    else { db.customers.push({ id: uid(), name, ...rec }); added++; }
  });
  if (added || updated || jobs) log('customer', `Imported customers: ${added} new, ${updated} updated, ${jobs} jobs`);
  persist(); toast(`${added} new customers, ${updated} filled in, ${jobs} jobs added${!(added || updated || jobs) ? ' (everything was already here)' : ''}`); render();
}
const invPaid = i => i.status === 'Paid' ? invTotal(i) : Math.min(invTotal(i), num(i.paid));
function importInvoices(text) {                    // past invoices (QuickBooks list): customer or Customer:Job, number, date, amount, paid
  const rows = parseCSV(text.replace(/^\uFEFF/, '')); if (rows.length < 2) return toast('That file has no rows');
  const h = rows[0].map(x => x.trim().toLowerCase()), ix = k => h.indexOf(k), g = (r, k) => (ix(k) < 0 ? '' : (r[ix(k)] || '').trim());
  if (ix('number') < 0 || ix('customer') < 0 || ix('amount') < 0) return toast('Invoices CSV needs number, customer and amount columns');
  let added = 0, skipped = 0, miss = 0, maxN = 0;
  rows.slice(1).forEach(r => {
    const number = g(r, 'number'), amt = num(g(r, 'amount').replace(/[$,]/g, '')); if (!number || amt <= 0) return;
    if (db.invoices.some(i => i.number === number)) return skipped++;
    const ref = g(r, 'customer'), ci = ref.indexOf(':'), cn = (ci > 0 ? ref.slice(0, ci) : ref).trim(), jn = ci > 0 ? ref.slice(ci + 1).trim() : '';
    const c = db.customers.find(x => x.name.toLowerCase() === cn.toLowerCase()); if (!c) return miss++;
    let job = jn ? db.jobs.find(j => j.customerId === c.id && j.name.toLowerCase() === jn.toLowerCase()) : null;
    if (!job) { const mine = db.jobs.filter(j => j.customerId === c.id); job = jn ? null : (mine.length === 1 ? mine[0] : mine.find(j => j.name === 'Prior work')); }
    if (!job) { job = { id: uid(), number: 'JOB-' + (++db.seq.job), customerId: c.id, name: jn || 'Prior work', estimateId: '', status: 'Completed', created: Date.now(), updated: Date.now() }; db.jobs.push(job); }
    const m = g(r, 'date').match(/(\d+)\/(\d+)\/(\d+)/), created = m ? new Date(+(m[3].length === 2 ? '20' + m[3] : m[3]), +m[1] - 1, +m[2], 12).getTime() : Date.now();
    const st = /^paid|deposited/i.test(g(r, 'status')) ? 'Paid' : 'Unpaid', paid = num(g(r, 'paid').replace(/[$,]/g, ''));
    db.invoices.push({ id: uid(), number, jobId: job.id, estimateId: '', customerId: c.id, created, status: st, paidOn: st === 'Paid' ? new Date(created).toISOString().slice(0, 10) : '', paid: st === 'Unpaid' && paid > 0 ? String(paid) : '', notes: 'Imported from QuickBooks', lines: [{ desc: 'Invoice ' + number + ' (imported from QuickBooks)', basis: 'amount', value: String(amt), amount: amt }] });
    maxN = Math.max(maxN, parseInt(number, 10) || 0); added++;
  });
  db.seq.inv = Math.max(db.seq.inv, maxN);
  if (added) log('invoice', `Imported ${added} past invoices`);
  persist(); toast(`Imported ${added} invoices${skipped ? `, ${skipped} already there` : ''}${miss ? `, ${miss} customers not found` : ''}`); render();
}
function importJobs(text) {
  const rows = parseCSV(text.replace(/^\uFEFF/, '')); if (rows.length < 2) return toast('That file has no rows');
  const h = rows[0].map(x => x.trim().toLowerCase()), iC = h.indexOf('customer'), iN = h.indexOf('name'); if (iC < 0 || iN < 0) return toast('Jobs CSV needs customer and name columns');
  let added = 0, miss = 0;
  rows.slice(1).forEach(r => {
    const cn = (r[iC] || '').trim(), nm = (r[iN] || '').trim(); if (!cn || !nm) return;
    const c = db.customers.find(x => x.name.toLowerCase() === cn.toLowerCase()); if (!c) return miss++;
    if (db.jobs.some(j => j.customerId === c.id && j.name.toLowerCase() === nm.toLowerCase())) return;
    const j = { id: uid(), number: 'JOB-' + (++db.seq.job), customerId: c.id, name: nm, estimateId: '', status: 'Active', created: Date.now(), updated: Date.now() }; db.jobs.push(j); added++;
  });
  if (added) log('job', `Imported ${added} jobs`);
  persist(); toast(`Imported ${added} jobs${miss ? `, ${miss} customers not found` : ''}`); render();
}


/* ---------- Bills: create one, or upload a photo / CSV of bills ---------- */
let bl = { mode: 'list', draft: null, photoBlob: null, url: '' };
const newBill = () => ({ vendor: '', ref: '', date: todayISO(), amount: '', jobId: '', poId: '', overhead: false, paid: false, note: '' });
function renderBills() {
  if (bl.mode === 'form') return renderBillForm();
  const list = db.costs.filter(c => c.source === 'bill').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const owed = r2(list.filter(c => !c.paid && c.status !== 'review').reduce((s, c) => s + num(c.amount), 0));
  view.innerHTML = `<h2>Bills</h2>
    <div class="btns nomt"><button class="btn" data-action="bill-new">+ Create bill</button><button class="btn ghost" data-action="bill-upload">Import bill</button></div>
    <input type="file" id="billup" accept="image/*,.csv,text/csv" hidden>
    <p class="mute">Import a photo of a bill, or a CSV with many bills (date, vendor, amount, job, po, overhead, note). <a class="lnk" data-action="bills-template">Get the CSV template</a></p>` +
    (list.length ? `<div class="card totals"><div class="t"><span>Unpaid bills</span><span>${money(owed)}</span></div></div>` : '') +
    (list.length ? list.map(c => `<div class="card" data-action="bill-open" data-id="${esc(c.id)}"><div class="row between"><div><b>${esc(c.vendor || 'Vendor')}</b> ${c.paid ? '<span class="pill">Paid</span>' : '<span class="pill warnp">Unpaid</span>'}${c.status === 'review' ? ' <span class="pill warnp">Review</span>' : ''}</div><div class="big">${money(c.amount)}</div></div><div>${esc(c.overhead || !c.jobId ? 'Overhead' : jobLabel(c.jobId))}${c.poId ? ' &middot; ' + esc(poOf(c.poId).number || '') : ''}</div><div class="mute">${esc(c.date || '')}${c.ref ? ' &middot; #' + esc(c.ref) : ''}${c.note ? ' &middot; ' + esc(c.note.slice(0, 60)) : ''}</div></div>`).join('') : '<div class="card empty">No bills yet. Create one or upload a photo.</div>');
}
function renderBillForm() {
  const d = bl.draft;
  view.innerHTML = `<div class="row between"><h2>${d.id ? 'Bill' : 'New bill'}</h2><button class="btn sm ghost" data-action="bill-back">Back</button></div>
    <div class="card"><label>Vendor</label><input data-bl="vendor" value="${esc(d.vendor)}" maxlength="80">
      <label>Bill number (optional)</label><input data-bl="ref" value="${esc(d.ref)}" maxlength="40">
      <label>Date</label><input type="date" data-bl="date" value="${esc(d.date)}">
      <label>Amount</label><input data-bl="amount" inputmode="decimal" value="${esc(d.amount)}" placeholder="0.00">
      <label>Apply to job</label><select data-bl="jobId">${jobOptions(d.jobId)}</select>
      <label>Purchase order (optional)</label><select data-bl="poId">${poOptions(d.poId)}</select>
      <label class="chk"><input type="checkbox" data-bl="overhead"${d.overhead ? ' checked' : ''}> Overhead / not a job cost</label>
      <label class="chk"><input type="checkbox" data-bl="paid"${d.paid ? ' checked' : ''}> Paid</label>
      <label>Note</label><textarea data-bl="note" rows="2" maxlength="300">${esc(d.note)}</textarea></div>
    <h3>Photo of the bill</h3><div class="card photo" id="billphoto"><div class="mute">No photo attached.</div></div>
    <div class="btns"><button class="btn ghost" data-action="bill-photo">${bl.photoBlob || d.id ? 'Replace photo' : 'Add photo'}</button></div>
    <input type="file" id="billimg" accept="image/*" hidden>
    <div class="btns"><button class="btn" data-action="billsave">Save</button>${d.id ? '<button class="btn danger" data-action="billdel">Delete</button>' : ''}</div>`;
  showBillPhoto();
}
async function showBillPhoto() {
  const box = $('#billphoto'); if (!box) return; let blob = bl.photoBlob;
  if (!blob && bl.draft && bl.draft.id) { try { const p = (await PH.all()).find(x => x.jobId === 'bill-' + bl.draft.id); blob = p && p.blob; } catch { } }
  if (bl.url) URL.revokeObjectURL(bl.url);
  if (blob) { bl.url = URL.createObjectURL(blob); box.innerHTML = `<img src="${bl.url}" alt="">`; }
}
async function saveBill() {
  const d = bl.draft, amt = num(d.amount); if (amt <= 0) return toast('Enter the amount');
  const po = poOf(d.poId); if (d.poId && !d.jobId && po.jobId) d.jobId = po.jobId;
  const rec = { date: d.date || todayISO(), vendor: (d.vendor || '').trim(), amount: String(r2(amt)), jobId: d.overhead ? '' : (d.jobId || ''), poId: d.poId || '', overhead: !!d.overhead, note: (d.note || '').trim(), ref: (d.ref || '').trim(), paid: !!d.paid, status: 'ok', source: 'bill' };
  let id = d.id; if (id) Object.assign(db.costs.find(c => c.id === id), rec); else { id = uid(); db.costs.push({ id, ...rec }); }
  if (bl.photoBlob) { try { await PH.put({ id: uid(), jobId: 'bill-' + id, blob: bl.photoBlob, note: 'Bill ' + (rec.ref || rec.vendor), user: user || 'Unknown', ts: Date.now() }); photoDirty = true; } catch { toast('Saved, but the photo could not be stored'); } }
  log('bill', `${d.id ? 'Updated' : 'Added'} bill ${money(amt)} from ${rec.vendor || 'vendor'}${rec.jobId ? ' for ' + jobOf(rec.jobId).number : ''}`);
  persist(); bl = { mode: 'list', draft: null, photoBlob: null, url: '' }; toast('Saved'); render();
}
async function deleteBillPhotos(id) { try { for (const p of (await PH.all()).filter(x => x.jobId === 'bill-' + id)) { await PH.del(p.id); db.deleted.push({ id: p.id, t: Date.now() }); } photoDirty = true; } catch { } }

/* ---------- Profit & Loss ---------- */
const jobCosts = id => r2(db.costs.filter(c => c.status !== 'review' && c.jobId === id).reduce((s, c) => s + num(c.amount), 0));
function renderPL() {
  const inv$ = r2(db.invoices.reduce((s, i) => s + invTotal(i), 0)), paid = r2(db.invoices.reduce((s, i) => s + invPaid(i), 0));
  const ok = db.costs.filter(c => c.status !== 'review'), cost = r2(ok.reduce((s, c) => s + num(c.amount), 0)), over = r2(ok.filter(c => !c.jobId).reduce((s, c) => s + num(c.amount), 0));
  const pend = r2(db.costs.filter(c => c.status === 'review').reduce((s, c) => s + num(c.amount), 0)), nrev = db.costs.filter(c => c.status === 'review').length;
  const cls = n => n < 0 ? 'neg' : 'posv', row = (a, b, c) => `<div class="t${c ? ' ' + c : ''}"><span>${a}</span><span>${b}</span></div>`;
  const jobs = [...db.jobs].sort((a, b) => b.updated - a.updated);
  view.innerHTML = `<h2>Profit &amp; Loss</h2>
    <div class="card totals">${row('Invoiced', money(inv$))}${row('Collected (paid invoices)', money(paid))}${row('Costs (confirmed receipts)', money(cost))}${row('&nbsp;&nbsp;of which overhead', money(over), 'mute')}
      ${row('Profit (invoiced - costs)', `<span class="${cls(inv$ - cost)}">${money(inv$ - cost)}</span>`, 'final')}${row('Cash (collected - costs)', `<span class="${cls(paid - cost)}">${money(paid - cost)}</span>`)}</div>
    ${nrev ? `<div class="card warn">${nrev} receipt${nrev > 1 ? 's are' : ' is'} waiting for review (${money(pend)}) and not counted yet. Open Accounting.</div>` : ''}
    <h3>By job</h3>` +
    (jobs.length ? jobs.map(j => {
      const e = estById(j.estimateId), billed = jobBilled(j.id), c = jobCosts(j.id), p = r2(billed - c), mg = billed ? (p / billed * 100) : 0, ep = e ? totalsOf(e.lines, e.taxRate).profit : null;
      return `<div class="card" data-action="plopen" data-id="${esc(j.id)}"><div class="row between"><div><b>${esc(j.number)}</b> ${esc(custName(j.customerId))}</div><div class="big ${cls(p)}">${money(p)}</div></div><div class="mute">${esc(j.name)}</div>
        <div class="grid2 sm"><div>Contract<br><b>${money(jobContract(j))}</b></div><div>Invoiced<br><b>${money(billed)}</b></div><div>Costs<br><b>${money(c)}</b></div><div>${billed ? 'Margin<br><b>' + mg.toFixed(0) + '%</b>' : ep !== null ? 'Est. profit<br><b>' + money(ep) + '</b>' : 'Margin<br><b>-</b>'}</div></div></div>`;
    }).join('') : '<div class="card empty">No jobs yet.</div>');
}

/* ---------- Summary ---------- */
const dayMs = 864e5, costTs = c => new Date((c.date || todayISO()) + 'T12:00:00').getTime();
function jobLastActivity(j) {
  const ts = [];
  db.invoices.filter(i => i.jobId === j.id).forEach(i => { ts.push(i.created); if (i.paidOn) ts.push(new Date(i.paidOn + 'T12:00:00').getTime()); });
  db.costs.filter(c => c.jobId === j.id).forEach(c => ts.push(costTs(c)));
  const e = estById(j.estimateId); if (e && e.updated) ts.push(e.updated);
  return ts.length ? Math.max(...ts) : 0;
}
function overallPLHTML() {
  const now = new Date(), m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime(), p0 = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(), y0 = new Date(now.getFullYear(), 0, 1).getTime(), s0 = new Date(2026, 3, 1).getTime();
  const ok = db.costs.filter(c => c.status !== 'review'), pend = db.costs.filter(c => c.status === 'review');
  const sum = a => r2(a.reduce((s, x) => s + x, 0)), cls = n => n < 0 ? 'neg' : 'posv';
  const mInv = sum(db.invoices.filter(i => i.created >= m0).map(invTotal)), mCost = sum(ok.filter(c => costTs(c) >= m0).map(c => num(c.amount)));
  const lInv = sum(db.invoices.filter(i => i.created >= p0 && i.created < m0).map(invTotal)), lCost = sum(ok.filter(c => costTs(c) >= p0 && costTs(c) < m0).map(c => num(c.amount)));
  const sInv = sum(db.invoices.filter(i => i.created >= s0).map(invTotal)), sCost = sum(ok.filter(c => costTs(c) >= s0).map(c => num(c.amount)));
  const yInv = sum(db.invoices.filter(i => i.created >= y0).map(invTotal)), yCost = sum(ok.filter(c => costTs(c) >= y0).map(c => num(c.amount)));
  const row = (a, b, c) => `<div class="t${c ? ' ' + c : ''}"><span>${a}</span><span>${b}</span></div>`;
  return `<div class="card totals"><div class="mute">${now.toLocaleString('en-US', { month: 'long', year: 'numeric' })}</div>
    <div class="t pl"><span>Profit this month</span><span class="${cls(mInv - mCost)}">${money(mInv - mCost)}</span></div>
    <div class="t pl"><span>Profit last month</span><span class="${cls(lInv - lCost)}">${money(lInv - lCost)}</span></div>
    <div class="t pl"><span>Profit since inception</span><span class="${cls(sInv - sCost)}">${money(sInv - sCost)}</span></div>
    <div class="mute mt">This month</div>${row('Invoiced', money(mInv))}${row('Costs', money(mCost))}
    <div class="mute mt">Year to date</div>${row('Invoiced', money(yInv))}${row('Costs', money(yCost))}${row('Profit', `<span class="${cls(yInv - yCost)}">${money(yInv - yCost)}</span>`, 'final')}</div>
    ${pend.length ? `<div class="card warn">${pend.length} cost${pend.length > 1 ? 's' : ''} (${money(sum(pend.map(c => num(c.amount))))}) still need review and are not counted. Open Accounts.</div>` : ''}`;
}
function activeJobsHTML() {
  const cut = Date.now() - 30 * dayMs, list = db.jobs.map(j => ({ j, t: jobLastActivity(j) })).filter(x => x.t >= cut).sort((a, b) => b.t - a.t);
  if (!list.length) return '<div class="card empty">No job activity in the last 30 days.</div>';
  return list.map(({ j }) => { const billed = jobBilled(j.id), c = jobCosts(j.id), p = r2(billed - c), mg = billed ? p / billed * 100 : 0;
    return `<div class="card" data-action="plopen" data-id="${esc(j.id)}"><div class="row between"><div><b>${esc(j.number)}</b> ${esc(custName(j.customerId))}</div><div class="big ${p < 0 ? 'neg' : 'posv'}">${money(p)}</div></div><div class="mute">${esc(j.name)}</div>
      <div class="grid2 sm"><div>Contract<br><b>${money(jobContract(j))}</b></div><div>Invoiced<br><b>${money(billed)}</b></div><div>Costs<br><b>${money(c)}</b></div><div>Margin<br><b>${billed ? mg.toFixed(0) + '%' : '-'}</b></div></div></div>`; }).join('');
}
function renderSummary() {
  const rows = db.activity.slice(-25).reverse();
  view.innerHTML = `
    <h2>Profit &amp; Loss</h2>${overallPLHTML()}
    <h3>Active jobs (last 30 days)</h3>${activeJobsHTML()}
    <h2 class="mt14">Last 25 activities</h2>
    <div class="card">${rows.length ? rows.map(a => `<div class="act"><span class="dot"></span><div><div>${esc(a.text)}</div><div class="mute">${esc(a.user)} &middot; ${esc(when(a.ts))}</div></div></div>`).join('')
      : '<div class="empty">Nothing yet. Create your first estimate.</div>'}</div>
    <div class="btns"><button class="btn" data-action="newest">+ New estimate</button></div>`;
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
  return `<div class="t"><span>Your cost (incl. material tax)</span><span>${money(t.cost)}</span></div>
    ${t.matTax ? `<div class="t mute"><span>&nbsp;&nbsp;of which sales tax</span><span>${money(t.matTax)}</span></div>` : ''}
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
      <label>Default markup % for new items</label><input data-f="defMarkup" inputmode="decimal" value="${esc(d.defMarkup)}">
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
    <div class="btns"><button class="btn ghost" data-action="mkjob">${(db.estimates.find(x => x.id === d.id) || {}).jobId ? 'Open job' : 'Save &amp; create job'}</button></div>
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
    <label class="chk"><input type="checkbox" data-i="${i}" data-f="taxPct"${num(l.taxPct) ? ' checked' : ''}> Material: ${esc(String(db.settings.matTax))}% sales tax added to my cost</label>
    <button class="star" data-action="tocat" data-i="${i}">Save to price catalog</button></div>`;
}

/* ---------- catalog picker (inside an estimate) ---------- */
const unitMoney = n => n >= 1 ? money(n) : '$' + n.toFixed(4);
const expired = c => c.valid && c.valid < todayISO();
function catRowsHTML(q, action) {
  const k = q.trim().toLowerCase();
  const list = db.catalog.filter(c => !k || (c.item + ' ' + c.desc + ' ' + c.supplier).toLowerCase().includes(k)).sort((a, b) => a.item.localeCompare(b.item));
  if (!list.length) return `<div class="card empty">${db.catalog.length ? 'No matches.' : 'The catalog is empty. Import a CSV from Summary &gt; Settings, or save items from an estimate.'}</div>`;
  return list.map(c => `<div class="card" data-action="${action}" data-id="${esc(c.id)}">
    <div class="row between"><b>${esc(c.item)}</b><span class="big">${unitMoney(num(c.cost))}${c.unit ? '<span class="mute"> /' + esc(c.unit) + '</span>' : ''}</span></div>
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
/* ---------- send email from the admin mailbox (Gmail API) ---------- */
let mailUi = null;   // { kind: 'est' | 'inv', id }
const b64u = str => { const b = new TextEncoder().encode(str); let t = ''; b.forEach(x => t += String.fromCharCode(x)); return btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const mimeWord = t => /^[\x20-\x7e]*$/.test(t) ? t : '=?UTF-8?B?' + btoa(String.fromCharCode(...new TextEncoder().encode(t))) + '?=';
async function sendMail(to, subject, text, html) {
  if (!tok || Date.now() > tokExp) await getToken();
  const bd = 'zb' + uid().replace(/\W/g, ''), raw = [`From: ${COMPANY.name} <${COMPANY.email}>`, `To: ${to}`, `Reply-To: ${COMPANY.email}`, `Subject: ${mimeWord(subject)}`, 'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${bd}"`, '',
    `--${bd}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: 8bit', '', text, `--${bd}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: 8bit', '', html, `--${bd}--`].join('\r\n');
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ raw: b64u(raw) }) });
  if (r.status === 401 || r.status === 403) { tok = null; localStorage.removeItem('zarch.tok'); throw new Error('auth'); }
  if (!r.ok) throw new Error('send ' + r.status);
}
const TD = 'padding:6px 8px;border-bottom:1px solid #ddd;', TDR = TD + 'text-align:right;white-space:nowrap;';
const emailShell = (title, inner) => `<div style="font-family:Arial,Helvetica,sans-serif;color:#111;max-width:640px;margin:auto"><img src="https://zarchelectric.github.io/zarch-app/logo.png" alt="Zarch Electric" width="150" style="display:block;margin-bottom:8px"><div style="font-size:12px;color:#444;margin-bottom:14px">${esc(COMPANY.legal)} &middot; ${esc(COMPANY.a1)}, ${esc(COMPANY.a2)}<br>${esc(COMPANY.phone)} &middot; ${esc(COMPANY.email)}</div><h2 style="margin:0 0 10px">${esc(title)}</h2>${inner}</div>`;
function proposalEmailHTML(e, note) {
  const c = custOf(e.customerId), t = totalsOf(e.lines, e.taxRate);
  const rows = e.lines.map(l => { const p = linePrice(l), q = num(l.qty) || 1; return `<tr><td style="${TD}"><b>${esc(l.item)}</b>${l.desc ? '<br>' + esc(l.desc) : ''}</td><td style="${TDR}">${esc(l.qty)}</td><td style="${TDR}">${money(p / q)}</td><td style="${TDR}">${money(p)}</td></tr>`; }).join('');
  return emailShell(`Proposal ${e.number}`, `${note ? `<p>${esc(note).replace(/\n/g, '<br>')}</p>` : ''}<p>Prepared for <b>${esc(c.name)}</b>${e.jobName ? '<br>Project: ' + esc(e.jobName) : ''}<br>${esc(longDate(e.created))}</p>
    ${e.scope ? `<p><b>Scope of work</b><br>${esc(e.scope).replace(/\n/g, '<br>')}</p>` : ''}
    <table style="width:100%;border-collapse:collapse;font-size:14px"><tr style="background:#eee"><th style="${TD}text-align:left">Description</th><th style="${TDR}">Qty</th><th style="${TDR}">Unit</th><th style="${TDR}">Amount</th></tr>${rows}</table>
    <p style="text-align:right;font-size:14px">Subtotal ${money(t.price)}${t.tax ? `<br>Sales tax (${esc(e.taxRate)}%) ${money(t.tax)}` : ''}<br><b style="font-size:17px">Total ${money(t.total)}</b></p>
    ${e.terms ? `<p style="font-size:12px;color:#444"><b>Terms</b><br>${esc(e.terms).replace(/\n/g, '<br>')}</p>` : ''}<p>To accept, reply to this email or call ${esc(COMPANY.phone)}.</p>`);
}
function invoiceEmailHTML(i, note) {
  const c = custOf(i.customerId), j = jobOf(i.jobId);
  return emailShell(`Invoice #${i.number}`, `${note ? `<p>${esc(note).replace(/\n/g, '<br>')}</p>` : ''}<p>Bill to <b>${esc(c.name)}</b>${j.name ? '<br>Project: ' + esc(j.name) : ''}<br>${esc(longDate(i.created))}</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">${i.lines.map(l => `<tr><td style="${TD}">${esc(l.desc)}</td><td style="${TDR}">${money(l.amount)}</td></tr>`).join('')}</table>
    <p style="text-align:right"><b style="font-size:17px">Amount due ${money(invTotal(i))}</b></p>${i.notes ? `<p style="font-size:12px;color:#444">${esc(i.notes).replace(/\n/g, '<br>')}</p>` : ''}`);
}
function mailPanelHTML() {
  const e = mailUi.kind === 'est' ? db.estimates.find(x => x.id === mailUi.id) : db.invoices.find(x => x.id === mailUi.id); if (!e) return '';
  const c = custOf(e.customerId), what = mailUi.kind === 'est' ? `Proposal ${e.number}` : `Invoice #${e.number}`;
  return `<div class="card noprint"><b>Send ${esc(what)} from ${esc(COMPANY.email)}</b>
    <label>To</label><input id="mto" type="email" inputmode="email" value="${esc(c.email || '')}" placeholder="customer@email.com">
    <label>Message (optional)</label><textarea id="mmsg" rows="3" maxlength="1000">Hello ${esc((c.name || '').split(' ')[0])},\n\nPlease see ${esc(what)} below. Let us know if you have any questions.</textarea>
    <div class="btns"><button class="btn" data-action="mailsend"${mailUi.busy ? ' disabled' : ''}>${mailUi.busy ? 'Sending...' : 'Send now'}</button><button class="btn ghost" data-action="mailapp">Use my email app</button><button class="btn ghost" data-action="mailcancel">Cancel</button></div>
    <p class="mute">Sends a copy of the ${mailUi.kind === 'est' ? 'proposal' : 'invoice'} in the body of the email. Replies come to ${esc(COMPANY.email)}.</p></div>`;
}
async function mailSend() {
  const to = ($('#mto').value || '').trim(), note = $('#mmsg').value || ''; if (!/^\S+@\S+\.\S+$/.test(to)) return toast('Enter a valid email address');
  const e = mailUi.kind === 'est' ? db.estimates.find(x => x.id === mailUi.id) : db.invoices.find(x => x.id === mailUi.id); if (!e) return;
  const est_ = mailUi.kind === 'est', subject = est_ ? `Proposal ${e.number} - ${COMPANY.name}` : `Invoice #${e.number} - ${COMPANY.name}`;
  const html = est_ ? proposalEmailHTML(e, note) : invoiceEmailHTML(e, note);
  const text = note + '\n\n' + (est_ ? e.lines.map(l => `- ${l.item}: ${money(linePrice(l))}`).join('\n') + `\n\nTotal: ${money(totalsOf(e.lines, e.taxRate).total)}` : `Amount due: ${money(invTotal(e))}`) + `\n\n${COMPANY.name}\n${COMPANY.phone}`;
  mailUi.busy = true; render();
  try { await sendMail(to, subject, text, html); log(est_ ? 'estimate' : 'invoice', `Emailed ${est_ ? 'proposal ' + e.number : 'invoice ' + e.number} to ${custOf(e.customerId).name} (${to})`); if (est_ && e.status === 'Draft') e.status = 'Sent'; persist(); mailUi = null; toast('Sent from ' + COMPANY.email); }
  catch (err) { mailUi.busy = false; toast(err.message === 'auth' ? 'Google sign-in needed. Open Settings, tap Connect, allow sending, then try again.' : 'Could not send (' + err.message + ')'); }
  render();
}
function renderProposal() {
  const e = db.estimates.find(x => x.id === est.viewId); if (!e) { est.mode = 'list'; return render(); }
  view.innerHTML = `<div class="row between noprint"><h2>${esc(e.number)}</h2><button class="btn sm ghost" data-action="pback">Back</button></div>
    ${proposalHTML(e)}
    <div class="btns noprint"><button class="btn" data-action="print">Print / Save as PDF</button><button class="btn" data-action="email">Email</button></div>
    ${mailUi && mailUi.kind === 'est' && mailUi.id === e.id ? mailPanelHTML() : ''}
    <p class="mute noprint">Email sends the proposal from ${esc(COMPANY.email)}. For a PDF, tap Print / Save as PDF.</p>`;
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

/* ---------- jobs ---------- */
const jobOf = id => db.jobs.find(j => j.id === id) || {};
const estById = id => db.estimates.find(e => e.id === id) || null;
const invTotal = i => r2(i.lines.reduce((s, l) => s + num(l.amount), 0));
const jobBilled = id => r2(db.invoices.filter(i => i.jobId === id).reduce((s, i) => s + invTotal(i), 0));
const jobContract = j => { const e = estById(j.estimateId); return e ? estTotal(e) : (num(j.contract) || jobBilled(j.id)); };   // no estimate on file (imported jobs): contract = what was invoiced
function makeJob(customerId, name, estimateId) {
  const j = { id: uid(), number: 'JOB-' + (++db.seq.job), customerId, name, estimateId: estimateId || '', status: 'Active', created: Date.now(), updated: Date.now() };
  db.jobs.push(j);
  const e = estById(estimateId); if (e) { e.jobId = j.id; e.status = 'Accepted'; }
  log('job', `Created ${j.number} for ${custName(customerId)}${name ? ' - ' + name : ''}`);
  persist(); return j;
}
let cv = { sub: 'jobs', id: null };
const cvSeg = () => `<div class="seg"><button data-action="cvsub" data-s="jobs" class="${cv.sub === 'jobs' ? 'on' : ''}">Jobs</button><button data-action="cvsub" data-s="custs" class="${cv.sub === 'custs' ? 'on' : ''}">Customers</button></div>`;
const custStats = id => { const js = db.jobs.filter(j => j.customerId === id), ids = new Set(js.map(j => j.id)); const inv$ = r2(db.invoices.filter(i => ids.has(i.jobId)).reduce((s, i) => s + invTotal(i), 0)), cost = r2(db.costs.filter(c => c.status !== 'review' && ids.has(c.jobId)).reduce((s, c) => s + num(c.amount), 0)); return { jobs: js, inv$, cost, profit: r2(inv$ - cost) }; };
function renderCustomers() {
  const list = [...db.customers].sort((a, b) => a.name.localeCompare(b.name));
  view.innerHTML = `<h2>Jobs</h2>${cvSeg()}` + (list.length ? list.map(c => { const t = custStats(c.id);
    return `<div class="card" data-action="cvopen" data-id="${esc(c.id)}"><div class="row between"><div><b>${esc(c.name)}</b></div><div class="big ${t.profit < 0 ? 'neg' : 'posv'}">${money(t.profit)}</div></div><div class="mute">${esc(c.phone || c.email || c.address || '')}</div>
      <div class="grid2 sm"><div>Jobs<br><b>${t.jobs.length}</b></div><div>Invoiced<br><b>${money(t.inv$)}</b></div><div>Costs<br><b>${money(t.cost)}</b></div><div>Profit<br><b>${money(t.profit)}</b></div></div></div>`; }).join('') : '<div class="card empty">No customers yet. Import them in Settings.</div>');
}
function renderCustomerDetail() {
  const c = custOf(cv.id); if (!c.id) { cv.id = null; return renderCustomers(); }
  const t = custStats(c.id), ids = new Set(t.jobs.map(j => j.id)), costs = db.costs.filter(x => ids.has(x.jobId)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  view.innerHTML = `<div class="row between"><h2>${esc(c.name)}</h2><button class="btn sm ghost" data-action="cvback">Back</button></div>
    <div class="card">${[c.address, c.phone, c.email].filter(Boolean).map(esc).join('<br>') || '<span class="mute">No contact details yet.</span>'}</div>
    <div class="card totals"><div class="t"><span>Invoiced</span><span>${money(t.inv$)}</span></div><div class="t"><span>Costs</span><span>${money(t.cost)}</span></div><div class="t final"><span>Profit</span><span class="${t.profit < 0 ? 'neg' : 'posv'}">${money(t.profit)}</span></div></div>
    <h3>Jobs</h3>` + (t.jobs.length ? t.jobs.map(j => `<div class="card" data-action="openjob" data-id="${esc(j.id)}"><div class="row between"><div><b>${esc(j.number)}</b> <span class="pill">${esc(j.status)}</span></div><div class="big">${money(jobBilled(j.id))}</div></div><div>${esc(j.name)}</div><div class="mute">Costs ${money(jobCosts(j.id))}</div></div>`).join('') : '<div class="card empty">No jobs yet.</div>') +
    `<h3>Costs on these jobs</h3>` + (costs.length ? costs.slice(0, 50).map(x => `<div class="card"><div class="row between"><b>${esc(x.vendor || 'Vendor')}</b><div class="big">${money(x.amount)}</div></div><div class="mute">${esc(x.date || '')} &middot; ${esc(jobOf(x.jobId).number || '')}</div></div>`).join('') : '<div class="card empty">No costs yet.</div>');
}
function renderJobs() {
  if (jb.mode === 'detail') return renderJobDetail();
  if (jb.mode === 'new') return renderJobNew();
  if (cv.sub === 'custs') return cv.id ? renderCustomerDetail() : renderCustomers();
  const list = [...db.jobs].sort((a, b) => b.updated - a.updated);
  view.innerHTML = `<h2>Jobs</h2>${cvSeg()}<div class="btns nomt"><button class="btn" data-action="jobnew">+ New job</button></div>` +
    (list.length ? list.map(j => `<div class="card" data-action="openjob" data-id="${esc(j.id)}"><div class="row between"><div><b>${esc(j.number)}</b> <span class="pill">${esc(j.status)}</span></div><div class="big">${money(jobContract(j))}</div></div><div>${esc(custName(j.customerId))}${j.name ? ' &middot; ' + esc(j.name) : ''}</div><div class="mute">Billed ${money(jobBilled(j.id))}</div></div>`).join('')
      : '<div class="card empty">No jobs yet. Open an estimate and tap "Save &amp; create job", or add one here.</div>');
}
function renderJobNew() {
  const d = jb.draft;
  const opts = `<option value="">Select customer...</option>` + [...db.customers].sort((a, b) => a.name.localeCompare(b.name)).map(c => `<option value="${esc(c.id)}"${d.customerId === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
  const ests = db.estimates.filter(e => !e.jobId && (!d.customerId || e.customerId === d.customerId));
  view.innerHTML = `<div class="row between"><h2>New job</h2><button class="btn sm ghost" data-action="jobback">Back</button></div>
    <div class="card"><label>Customer</label><select data-j="customerId">${opts}</select>
    <label>Job name</label><input data-j="name" value="${esc(d.name)}" maxlength="100">
    <label>Estimate (optional)</label><select data-j="estimateId"><option value="">None</option>${ests.map(e => `<option value="${esc(e.id)}"${d.estimateId === e.id ? ' selected' : ''}>${esc(e.number)} - ${esc(custName(e.customerId))} - ${money(estTotal(e))}</option>`).join('')}</select></div>
    <div class="btns"><button class="btn" data-action="jobcreate">Create job</button></div>`;
}
let photoUrls = [];
function renderJobDetail() {
  const j = db.jobs.find(x => x.id === jb.id); if (!j) { jb.mode = 'list'; return render(); }
  const e = estById(j.estimateId), contract = jobContract(j), billed = jobBilled(j.id);
  view.innerHTML = `<div class="row between"><h2>${esc(j.number)}</h2><button class="btn sm ghost" data-action="jobback">Back</button></div>
    <div class="card"><div class="big">${esc(custName(j.customerId))}</div><div>${esc(j.name)}</div>
    <label>Status</label><select data-js="status">${['Active', 'On hold', 'Completed'].map(s => `<option${j.status === s ? ' selected' : ''}>${s}</option>`).join('')}</select></div>
    <div class="card totals"><div class="t"><span>Estimate ${e ? esc(e.number) : '(none)'}</span><span>${money(contract)}</span></div><div class="t"><span>Billed so far</span><span>${money(billed)}</span></div><div class="t final"><span>Left to bill</span><span>${money(contract - billed)}</span></div></div>
    <div class="btns">${e ? '<button class="btn" data-action="jobinvoice">Create invoice</button><button class="btn ghost" data-action="jobproposal">View proposal</button>' : '<button class="btn ghost" data-action="jobback">Invoices need an estimate on the job</button>'}</div>
    <div class="btns"><button class="btn danger sm" data-action="jobdel">Delete this job</button></div>
    <h3>Photos &amp; notes</h3>
    <div class="card"><label>Note for the next photo</label><textarea id="pnote" rows="2" maxlength="500" placeholder="What does this photo show?"></textarea>
    <div class="btns"><button class="btn" data-action="addphoto">Add photo</button></div>
    <input type="file" id="photofile" accept="image/*" multiple hidden></div>
    <div id="gallery"><div class="empty">Loading photos...</div></div>`;
  loadGallery(j.id);
}
/* photos live in IndexedDB on this device (they are too big for the normal store) */
const PH = {
  _db: null,
  open() { return this._db || (this._db = new Promise((res, rej) => { const r = indexedDB.open('zarch-photos', 1); r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); })); },
  async put(p) { const d = await this.open(); return new Promise((res, rej) => { const t = d.transaction('photos', 'readwrite'); t.objectStore('photos').put(p); t.oncomplete = res; t.onerror = () => rej(t.error); }); },
  async all() { const d = await this.open(); return new Promise((res, rej) => { const q = d.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); },
  async del(id) { const d = await this.open(); return new Promise((res, rej) => { const t = d.transaction('photos', 'readwrite'); t.objectStore('photos').delete(id); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
};
async function shrink(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('encode')), 'image/jpeg', .8));
}
async function loadGallery(jobId) {
  let list = [];
  try { list = (await PH.all()).filter(p => p.jobId === jobId).sort((a, b) => b.ts - a.ts); } catch { }
  const box = $('#gallery'); if (!box) return;
  photoUrls.forEach(u => URL.revokeObjectURL(u)); photoUrls = [];
  box.innerHTML = list.length ? list.map(p => { const u = URL.createObjectURL(p.blob); photoUrls.push(u);
    return `<div class="card photo"><img src="${u}" alt=""><div>${p.note ? esc(p.note) : '<span class="mute">No note</span>'}</div><div class="row between"><span class="mute">${esc(p.user)} &middot; ${esc(when(p.ts))}</span><button class="btn sm danger" data-action="delphoto" data-id="${esc(p.id)}">Delete</button></div></div>`; }).join('')
    : '<div class="card empty">No photos yet.</div>';
}
async function addPhotos(files) {
  const j = db.jobs.find(x => x.id === jb.id); if (!j) return;
  const note = (($('#pnote') || {}).value || '').trim(); let n = 0;
  for (const f of files) { try { await PH.put({ id: uid(), jobId: j.id, blob: await shrink(f), note, user: user || 'Unknown', ts: Date.now() }); n++; } catch { toast('Could not save one photo'); } }
  if (n) { photoDirty = true; log('photo', `Added ${n} photo${n > 1 ? 's' : ''} to ${j.number}${note ? ': ' + note.slice(0, 60) : ''}`); j.updated = Date.now(); persist(); toast(`Added ${n} photo${n > 1 ? 's' : ''}`); if ($('#pnote')) $('#pnote').value = ''; }
  loadGallery(j.id);
}

/* ---------- invoices ---------- */
const blankInvLine = () => ({ basis: 'pct', value: '', desc: '' });
const newInvDraft = jobId => ({ jobId: jobId || '', notes: '', lines: [blankInvLine()] });
const invLineAmt = (l, contract) => l.basis === 'pct' ? r2(contract * num(l.value) / 100) : r2(num(l.value));
const invLineDesc = (l, e) => (l.desc || '').trim() || (l.basis === 'pct' ? `${num(l.value)}% of ${e ? e.number : 'contract'}` : 'Progress billing');
function invCalc(d) {
  const j = db.jobs.find(x => x.id === d.jobId), e = j && estById(j.estimateId);
  const contract = e ? estTotal(e) : 0, billed = j ? jobBilled(j.id) : 0;
  const amts = d.lines.map(l => invLineAmt(l, contract)), total = r2(amts.reduce((s, x) => s + x, 0));
  return { j, e, contract, billed, remaining: r2(contract - billed), amts, total };
}
function invSummaryHTML(d) {
  const c = invCalc(d); if (!c.j) return '<div class="t"><span>Pick a job above</span><span></span></div>';
  const over = c.total > c.remaining + .005;
  return `<div class="t"><span>Estimate ${esc(c.e.number)}</span><span>${money(c.contract)}</span></div><div class="t"><span>Already billed</span><span>${money(c.billed)}</span></div><div class="t"><span>Left to bill</span><span>${money(c.remaining)}</span></div><div class="t final"><span>This invoice</span><span class="${over ? 'bad' : ''}">${money(c.total)}</span></div>${over ? '<div class="t bad"><span>More than is left to bill</span><span></span></div>' : ''}`;
}
function invLineHTML(l, i, c) {
  return `<div class="card line"><button class="x" data-action="invrm" data-i="${i}" aria-label="Remove">&times;</button><div class="line-no">LINE ${i + 1}</div>
    <div class="grid2"><div><label>Bill by</label><select data-v="basis" data-i="${i}"><option value="pct"${l.basis === 'pct' ? ' selected' : ''}>% of estimate</option><option value="amt"${l.basis === 'amt' ? ' selected' : ''}>Dollar amount</option></select></div>
    <div><label>${l.basis === 'pct' ? 'Percent (%)' : 'Amount ($)'}</label><input data-v="value" data-i="${i}" inputmode="decimal" value="${esc(l.value)}"></div></div>
    <label>Description (optional)</label><input data-v="desc" data-i="${i}" value="${esc(l.desc)}" maxlength="200" placeholder="${esc(invLineDesc({ ...l, desc: '' }, c.e))}">
    <label>Amount</label><input readonly id="ia-${i}" value="${(c.amts[i] || 0).toFixed(2)}"></div>`;
}
function renderInvoices() {
  if (inv.mode === 'view') return renderInvoiceView();
  if (inv.mode === 'new') return renderInvoiceNew();
  const list = [...db.invoices].sort((a, b) => b.created - a.created);
  view.innerHTML = `<h2>Get Paid</h2><div class="btns nomt"><button class="btn" data-action="invnew">+ New invoice</button><button class="btn ghost" data-action="import-inv">Import invoices (CSV)</button></div><input type="file" id="invfile" accept=".csv,text/csv" hidden>` +
    (list.length ? list.map(i => `<div class="card" data-action="invopen" data-id="${esc(i.id)}"><div class="row between"><div><b>#${esc(i.number)}</b> <span class="pill">${esc(i.status)}</span></div><div class="big">${money(invTotal(i))}</div></div><div>${esc(custName(i.customerId))} &middot; ${esc(jobOf(i.jobId).number || '')}</div><div class="mute">${esc(longDate(i.created))}</div></div>`).join('')
      : '<div class="card empty">No invoices yet.</div>');
}
function renderInvoiceNew() {
  const d = inv.draft, c = invCalc(d), jobs = db.jobs.filter(j => j.estimateId);
  view.innerHTML = `<div class="row between"><h2>New invoice</h2><button class="btn sm ghost" data-action="invback">Back</button></div>
    <div class="card"><label>Job</label><select data-v="jobId"><option value="">Select job...</option>${jobs.map(j => `<option value="${esc(j.id)}"${d.jobId === j.id ? ' selected' : ''}>${esc(j.number)} - ${esc(custName(j.customerId))}${j.name ? ' - ' + esc(j.name) : ''}</option>`).join('')}</select>
    ${jobs.length ? '' : '<p class="mute">Invoices bill against an estimate. Create a job from an estimate first.</p>'}</div>
    <h3>Billing lines</h3><div id="ilines">${d.lines.map((l, i) => invLineHTML(l, i, c)).join('')}</div>
    <div class="btns"><button class="btn ghost" data-action="invaddline">+ Add billing line</button></div>
    <h3>Notes</h3><div class="card"><textarea data-v="notes" rows="2" maxlength="500" placeholder="Optional message or payment terms">${esc(d.notes)}</textarea></div>
    <div class="card totals" id="itot">${invSummaryHTML(d)}</div>
    <div class="btns"><button class="btn" data-action="invsave">Create invoice</button></div>`;
}
function saveInvoice() {
  const d = inv.draft, c = invCalc(d);
  if (!c.j) return toast('Pick a job');
  if (!(c.total > 0)) return toast('Enter an amount to bill');
  if (c.total > c.remaining + .005) return toast('That is more than is left to bill on this estimate');
  const i = { id: uid(), number: String(++db.seq.inv), jobId: c.j.id, estimateId: c.e.id, customerId: c.j.customerId, created: Date.now(), status: 'Unpaid', paidOn: '', notes: d.notes.trim(),
    lines: d.lines.map((l, k) => ({ desc: invLineDesc(l, c.e), basis: l.basis, value: l.value, amount: c.amts[k] })).filter(l => l.amount > 0) };
  db.invoices.push(i); c.j.updated = Date.now();
  log('invoice', `Created invoice ${i.number} for ${custName(i.customerId)} - ${money(invTotal(i))}`);
  persist(); inv = { mode: 'view', id: i.id, draft: null }; render(); window.scrollTo(0, 0);
}
function invoiceHTML(i) {
  const c = custOf(i.customerId), j = jobOf(i.jobId), e = estById(i.estimateId), contract = e ? estTotal(e) : 0, total = invTotal(i);
  const prior = r2(db.invoices.filter(x => x.jobId === i.jobId && x.created < i.created).reduce((s, x) => s + invTotal(x), 0));
  return `<div class="paper">
    <div class="ph"><div class="co"><b>${esc(COMPANY.name)}</b>${esc(COMPANY.legal)}<br>${esc(COMPANY.a1)}<br>${esc(COMPANY.a2)}<br>${esc(COMPANY.phone)}<br>${esc(COMPANY.email)}</div><img src="logo.png" alt="Zarch Electric"></div>
    <div class="two"><div><h1>INVOICE</h1></div><div class="meta"><b>#${esc(i.number)}</b><br>${esc(longDate(i.created))}<br>${i.status === 'Paid' ? 'PAID ' + esc(i.paidOn) : 'Due on receipt'}</div></div>
    <div class="two"><div><div class="lab">Bill to</div><b>${esc(c.name)}</b>${c.company ? '<br>' + esc(c.company) : ''}${c.address ? '<br>' + esc(c.address) : ''}${c.email ? '<br>' + esc(c.email) : ''}</div>
      <div class="meta"><div class="lab">Project</div>${esc(j.number || '')}${j.name ? '<br>' + esc(j.name) : ''}${e ? '<br>Estimate ' + esc(e.number) : ''}</div></div>
    <table><thead><tr><th>Description</th><th class="n">Amount</th></tr></thead><tbody>${i.lines.map(l => `<tr><td>${esc(l.desc)}</td><td class="n">${money(l.amount)}</td></tr>`).join('')}</tbody></table>
    <div class="sum"><div><span>Contract total</span><span>${money(contract)}</span></div><div><span>Previously billed</span><span>${money(prior)}</span></div><div><span>This invoice</span><span>${money(total)}</span></div><div><span>Balance on contract</span><span>${money(contract - prior - total)}</span></div><div class="tot"><span>Amount due</span><span>${money(i.status === 'Paid' ? 0 : total)}</span></div></div>
    ${i.notes ? `<div class="lab mt14">Notes</div><div class="terms">${esc(i.notes)}</div>` : ''}</div>`;
}
function renderInvoiceView() {
  const i = db.invoices.find(x => x.id === inv.id); if (!i) { inv.mode = 'list'; return render(); }
  view.innerHTML = `<div class="row between noprint"><h2>Invoice #${esc(i.number)}</h2><button class="btn sm ghost" data-action="invback">Back</button></div>
    ${invoiceHTML(i)}
    <div class="btns noprint"><button class="btn" data-action="print">Print / Save as PDF</button><button class="btn" data-action="invemail">Email</button></div>
    ${mailUi && mailUi.kind === 'inv' && mailUi.id === i.id ? mailPanelHTML() : ''}
    <div class="btns noprint"><button class="btn ghost" data-action="invpaid">${i.status === 'Paid' ? 'Mark as unpaid' : 'Mark as paid'}</button><button class="btn danger" data-action="invdelete">Delete</button></div>`;
}
function emailInvoice(i) {
  const c = custOf(i.customerId), j = jobOf(i.jobId);
  const body = [`Hello ${c.name || ''},`, '', `Please find invoice #${i.number}${j.name ? ' for ' + j.name : ''}.`, '', ...i.lines.map(l => `- ${l.desc}: ${money(l.amount)}`), '', `Amount due: ${money(invTotal(i))}`, '', i.notes || '', '', 'Thank you,', COMPANY.name, COMPANY.phone, COMPANY.email].join('\n');
  const a = document.createElement('a');
  a.href = `mailto:${encodeURIComponent(c.email || '')}?subject=${encodeURIComponent(`Invoice #${i.number} - ${COMPANY.name}`)}&body=${encodeURIComponent(body)}`;
  a.click(); log('invoice', `Opened email for invoice ${i.number} to ${c.name}`); persist();
}
function invUpdate(d) {
  const c = invCalc(d); d.lines.forEach((l, i) => { const a = $('#ia-' + i); if (a) a.value = (c.amts[i] || 0).toFixed(2); });
  const t = $('#itot'); if (t) t.innerHTML = invSummaryHTML(d);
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
  const sc = ev.target.closest('[data-sel]');
  if (sc && sel.on && sc.dataset.sel === sel.kind) { const id = sc.dataset.id; sel.ids.has(id) ? sel.ids.delete(id) : sel.ids.add(id); return render(); }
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
      const l = { item: c.item, desc: c.desc, qty: '1', cost: c.cost, markup: c.markup !== '' && c.markup != null ? String(c.markup) : d.defMarkup, taxPct: c.unit === 'hr' ? '0' : String(db.settings.matTax) };
      if (d.lines.length === 1 && !d.lines[0].item.trim() && !num(d.lines[0].cost)) d.lines[0] = l; else d.lines.push(l);
      toast(expired(c) ? 'Added. Note: this price quote has expired' : 'Added ' + c.item); return; }
    case 'save': { const e = saveEstimate(); if (e) { toast('Saved ' + e.number); est.mode = 'list'; est.draft = null; render(); } return; }
    case 'saveview': { const e = saveEstimate(); if (e) { est.viewId = e.id; est.mode = 'proposal'; render(); window.scrollTo(0, 0); } return; }
    case 'pback': mailUi = null; est.mode = est.draft ? 'edit' : 'list'; return render();
    case 'print': return window.print();
    case 'email': mailUi = { kind: 'est', id: est.viewId }; return render();
    case 'invemail': mailUi = { kind: 'inv', id: inv.id }; return render();
    case 'mailcancel': mailUi = null; return render();
    case 'mailsend': return mailSend();
    case 'mailapp': { const k = mailUi.kind, id = mailUi.id; mailUi = null; render(); return k === 'est' ? emailEstimate(db.estimates.find(x => x.id === id)) : emailInvoice(db.invoices.find(x => x.id === id)); }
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
    case 'mkjob': { const e = saveEstimate(); if (!e) return; let j = db.jobs.find(x => x.id === e.jobId); if (!j) j = makeJob(e.customerId, e.jobName, e.id);
      jb = { mode: 'detail', id: j.id, draft: null }; est.mode = 'list'; est.draft = null; return setTab('jobs'); }
    case 'jobnew': jb = { mode: 'new', id: null, draft: { customerId: '', name: '', estimateId: '' } }; return render();
    case 'jobdel': { const j = db.jobs.find(x => x.id === jb.id); if (!j) return; if (!confirm(`Delete ${j.number} ${j.name}? Its costs go back to review and photos are removed.`)) return; const r = removeJobs([j.id]); if (!r.n) return toast('This job has invoices. Delete those first.'); log('job', `Deleted ${j.number}`); persist(); jb = { mode: 'list', id: null, draft: null }; toast('Job deleted'); return render(); }
    case 'jobback': jb = { mode: 'list', id: null, draft: null }; return render();
    case 'jobcreate': { const x = jb.draft; if (!x.customerId) return toast('Pick a customer'); const j = makeJob(x.customerId, x.name.trim(), x.estimateId); jb = { mode: 'detail', id: j.id, draft: null }; return render(); }
    case 'openjob': jb = { mode: 'detail', id: el.dataset.id, draft: null }; return render();
    case 'jobinvoice': inv = { mode: 'new', id: null, draft: newInvDraft(jb.id) }; return setTab('invoices');
    case 'jobproposal': { const j = jobOf(jb.id); est = { sub: 'estimates', mode: 'proposal', viewId: j.estimateId, draft: null, picker: false }; return setTab('estimates'); }
    case 'addphoto': return $('#photofile').click();
    case 'delphoto': { if (!confirm('Delete this photo?')) return; const pid = el.dataset.id; return PH.del(pid).then(() => { db.deleted.push({ id: pid, t: Date.now() }); persist(); photoDirty = true; loadGallery(jb.id); }); }
    case 'invnew': inv = { mode: 'new', id: null, draft: newInvDraft('') }; return render();
    case 'invback': mailUi = null; inv = { mode: 'list', id: null, draft: null }; return render();
    case 'invopen': inv = { mode: 'view', id: el.dataset.id, draft: null }; return render();
    case 'invaddline': inv.draft.lines.push(blankInvLine()); return renderInvoiceNew();
    case 'invrm': { const ls = inv.draft.lines; if (ls.length > 1) ls.splice(+el.dataset.i, 1); else ls[0] = blankInvLine(); return renderInvoiceNew(); }
    case 'invsave': return saveInvoice();
    case 'invpaid': { const i = db.invoices.find(x => x.id === inv.id); if (!i) return; i.status = i.status === 'Paid' ? 'Unpaid' : 'Paid'; i.paidOn = i.status === 'Paid' ? todayISO() : '';
      log('invoice', `Invoice ${i.number} marked ${i.status.toLowerCase()} - ${money(invTotal(i))}`); persist(); return render(); }
    case 'invdelete': { const i = db.invoices.find(x => x.id === inv.id); if (!i || !confirm('Delete this invoice?')) return; db.invoices = db.invoices.filter(x => x !== i); log('invoice', `Deleted invoice ${i.number}`); persist(); inv = { mode: 'list', id: null, draft: null }; toast('Deleted'); return render(); }
    case 'cvsub': cv = { sub: el.dataset.s, id: null }; return render();
    case 'cvopen': cv.id = el.dataset.id; window.scrollTo(0, 0); return render();
    case 'cvback': cv.id = null; return render();
    case 'selassign': { const jid = $('#bulkjob').value, ids = [...sel.ids]; if (!ids.length) return;
      ids.forEach(id => { const c = db.costs.find(x => x.id === id); if (c) { c.jobId = jid; c.overhead = !jid; c.status = 'ok'; } });
      log('receipt', `Assigned ${ids.length} receipts to ${jid ? jobOf(jid).number : 'overhead'}`); persist(); sel = { on: false, kind: sel.kind, ids: new Set() }; toast(`Assigned ${ids.length}`); return render(); }
    case 'bill-new': bl = { mode: 'form', draft: newBill(), photoBlob: null, url: '' }; return render();
    case 'bill-open': { const c = db.costs.find(x => x.id === el.dataset.id); if (!c) return; bl = { mode: 'form', draft: { ...newBill(), ...c }, photoBlob: null, url: '' }; return render(); }
    case 'bill-back': bl = { mode: 'list', draft: null, photoBlob: null, url: '' }; return render();
    case 'bill-upload': return $('#billup').click();
    case 'bill-photo': return $('#billimg').click();
    case 'billsave': return saveBill();
    case 'billdel': { if (!confirm('Delete this bill?')) return; const id = bl.draft.id; db.costs = db.costs.filter(c => c.id !== id); deleteBillPhotos(id); persist(); bl = { mode: 'list', draft: null, photoBlob: null, url: '' }; toast('Deleted'); return render(); }
    case 'selon': sel.on = true; sel.ids = new Set(); return render();
    case 'seldone': sel.on = false; sel.ids = new Set(); return render();
    case 'selall': { const ids = [...view.querySelectorAll('.card[data-sel]')].map(c => c.dataset.id); sel.ids = ids.every(i => sel.ids.has(i)) ? new Set() : new Set(ids); return render(); }
    case 'seldel': return deleteSelected();
    case 'drive': return syncTap();
    case 'import-job': return $('#jobfile').click();
    case 'import-inv': return $('#invfile').click();
    case 'import-bills': return $('#billfile').click();
    case 'bills-template': return billsTemplate();
    case 'import-bank': return $('#bankfile').click();
    case 'checkmail': return checkMail(true);
    case 'mailallow': localStorage.removeItem('zarch.scope'); tok = null; localStorage.removeItem('zarch.tok'); return connectDrive();
    case 'acsub': ac.sub = el.dataset.s; return render();
    case 'acback': ac.mode = 'list'; ac.draft = null; return render();
    case 'accost-new': ac = { sub: 'costs', mode: 'cost', draft: { date: todayISO(), vendor: '', amount: '', jobId: '', poId: '', overhead: false, note: '', status: 'ok' } }; return render();
    case 'accost-open': { const c = db.costs.find(x => x.id === el.dataset.id); if (!c) return; ac = { sub: 'costs', mode: 'cost', draft: { ...c } }; return render(); }
    case 'costsave': return saveCost();
    case 'costdel': { if (!confirm('Delete this receipt?')) return; db.costs = db.costs.filter(c => c.id !== ac.draft.id); persist(); ac = { sub: 'costs', mode: 'list', draft: null }; toast('Deleted'); return render(); }
    case 'acpo-new': ac = { sub: 'pos', mode: 'po', draft: { vendor: '', jobId: '', desc: '', amount: '', status: 'Open' } }; return render();
    case 'acpo-open': { const p = db.pos.find(x => x.id === el.dataset.id); if (!p) return; ac = { sub: 'pos', mode: 'po', draft: { ...p } }; return render(); }
    case 'posave': { const d = ac.draft; if (!(d.vendor || '').trim()) return toast('Enter the vendor');
      const rec = { vendor: d.vendor.trim(), jobId: d.jobId || '', desc: (d.desc || '').trim(), amount: String(r2(num(d.amount))), status: d.status || 'Open' };
      if (d.id) Object.assign(db.pos.find(p => p.id === d.id), rec); else { d.number = 'PO-' + String(++db.seq.po).padStart(4, '0'); db.pos.push({ id: uid(), number: d.number, created: Date.now(), ...rec }); }
      log('po', `${d.id ? 'Updated' : 'Created'} ${d.number} - ${rec.vendor} ${money(rec.amount)}`); persist(); ac = { sub: 'pos', mode: 'list', draft: null }; toast('Saved'); return render(); }
    case 'podel': { if (!confirm('Delete this PO?')) return; db.pos = db.pos.filter(p => p.id !== ac.draft.id); persist(); ac = { sub: 'pos', mode: 'list', draft: null }; toast('Deleted'); return render(); }
    case 'plopen': jb = { mode: 'detail', id: el.dataset.id, draft: null }; return setTab('jobs');
    case 'savetax': { const v = num($('#mattax').value); if (v < 0 || v > 20) return toast('Enter a rate like 7'); db.settings.matTax = String(v); persist(); return toast('Saved. Applies to new items.'); }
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
  if (t.dataset.a !== undefined && ac.draft) { ac.draft[t.dataset.a] = t.type === 'checkbox' ? t.checked : t.value; return; }
  if (t.dataset.bl !== undefined && bl.draft) { bl.draft[t.dataset.bl] = t.type === 'checkbox' ? t.checked : t.value; return; }
  if (t.dataset.q) { const box = $('#catlist'); if (box) box.innerHTML = catRowsHTML(t.value, t.dataset.q === 'pick' ? 'pick' : 'catedit'); return; }
  if (t.dataset.k && cat.draft) { cat.draft[t.dataset.k] = t.value; return; }
  if (t.tagName === 'SELECT') return;
  if (t.dataset.j !== undefined && jb.draft) { jb.draft[t.dataset.j] = t.value; return; }
  if (t.dataset.v !== undefined && inv.draft) { const dd = inv.draft; if (t.dataset.i !== undefined) dd.lines[+t.dataset.i][t.dataset.v] = t.value; else dd[t.dataset.v] = t.value; invUpdate(dd); return; }
  const d = est.draft; if (!d || tab !== 'estimates') return;
  if (t.dataset.c) { d.newCust = d.newCust || {}; d.newCust[t.dataset.c] = t.value; return; }
  const f = t.dataset.f; if (!f) return;
  if (t.dataset.i !== undefined) {
    const i = +t.dataset.i; d.lines[i][f] = t.type === 'checkbox' ? (t.checked ? String(db.settings.matTax) : '0') : t.value;
    const p = $('#p-' + i); if (p) p.value = linePrice(d.lines[i]).toFixed(2);
    $('#totals').innerHTML = editorTotalsHTML(d);
  } else if (f !== 'customerId') { d[f] = t.value; if (f === 'taxRate') $('#totals').innerHTML = editorTotalsHTML(d); }
});
view.addEventListener('change', ev => {
  const t = ev.target, d = est.draft;
  if (t.dataset.a !== undefined && ac.draft) { ac.draft[t.dataset.a] = t.type === 'checkbox' ? t.checked : t.value; if (t.type === 'checkbox') render(); return; }
  if (t.dataset.bl !== undefined && bl.draft) { bl.draft[t.dataset.bl] = t.type === 'checkbox' ? t.checked : t.value; return; }
  if (t.id === 'jobfile') return readFile(t, importJobs);
  if (t.id === 'billfile') return readFile(t, importBills);
  if (t.id === 'billup') { const f = t.files && t.files[0]; if (!f) return; if (/\.csv$/i.test(f.name) || /csv/.test(f.type)) return readFile(t, importBills); t.value = ''; return shrink(f).then(b => { bl = { mode: 'form', draft: newBill(), photoBlob: b, url: '' }; render(); }).catch(() => toast('Could not read that photo')); }
  if (t.id === 'billimg') { const f = t.files && t.files[0]; if (!f) return; t.value = ''; return shrink(f).then(b => { bl.photoBlob = b; showBillPhoto(); }).catch(() => toast('Could not read that photo')); }
  if (t.id === 'invfile') return readFile(t, importInvoices);
  if (t.id === 'bankfile') return readFile(t, importBank);
  if (t.id === 'csvfile') return readFile(t, importCustomers);
  if (t.id === 'catfile') return readFile(t, x => importCSV(x, 'cat'));
  if (t.id === 'bakfile') return readFile(t, txt => {
    try { const n = JSON.parse(txt); if (n.v !== 1 || !Array.isArray(n.estimates)) throw 0;
      if (!confirm('Replace everything on this device with the backup?')) return;
      db = migrate(n); persist(); toast('Backup restored'); render(); } catch { toast('That is not a valid backup file'); } });
  if (t.id === 'photofile') { const fs = [...t.files]; t.value = ''; return addPhotos(fs); }
  if (t.dataset.js === 'status') { const j = db.jobs.find(x => x.id === jb.id); if (j) { j.status = t.value; j.updated = Date.now(); log('job', `${j.number} marked ${j.status}`); persist(); toast('Updated'); } return; }
  if (t.dataset.j !== undefined && jb.draft && t.tagName === 'SELECT') {
    const x = jb.draft; x[t.dataset.j] = t.value;
    if (t.dataset.j === 'customerId') x.estimateId = '';
    if (t.dataset.j === 'estimateId') { const e = estById(t.value); if (e) { x.customerId = e.customerId; if (!x.name) x.name = e.jobName || ''; } }
    return renderJobNew();
  }
  if (t.dataset.v !== undefined && inv.draft && t.tagName === 'SELECT') {
    const dd = inv.draft; if (t.dataset.i !== undefined) dd.lines[+t.dataset.i][t.dataset.v] = t.value; else dd[t.dataset.v] = t.value;
    return renderInvoiceNew();
  }
  if (d && t.dataset.f === 'customerId') { d.customerId = t.value; if (t.value === '__new' && !d.newCust) d.newCust = {}; renderEditor(); }
});

/* ---------- splash: a crackle across the wire gap grows into a few branching bolts that reach the screen edges ---------- */
function splash() {
  const sp = $('#splash'), cv = $('#arc'), img = $('.mark img');
  const done = () => { sp.classList.add('hide'); setTimeout(() => sp.remove(), 600); };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setTimeout(done, 900);
  const ctx = cv.getContext('2d'); let W = 0, H = 0;
  const size = () => { const dpr = Math.min(devicePixelRatio || 1, 1.5); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size(); addEventListener('resize', size);
  const TOTAL = 2600, GROW0 = 700, GROW1 = 2000;
  const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = v => v * v * (3 - 2 * v);
  const jag = (p, q) => {                                   // midpoint displacement: a natural jagged bolt
    let pts = [p, q];
    for (let k = 0; k < 7; k++) {
      const n = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
        if (l < 9) { n.push(b); continue; }
        const o = (Math.random() - .5) * l * .5;
        n.push([(a[0] + b[0]) / 2 - dy / l * o, (a[1] + b[1]) / 2 + dx / l * o], b);
      }
      pts = n;
    }
    return pts;
  };
  const bolts = (p, q, w, depth, out) => {                  // a bolt plus thin forks that peel off it
    const pts = jag(p, q), path = new Path2D(); pts.forEach((c, i) => i ? path.lineTo(c[0], c[1]) : path.moveTo(c[0], c[1])); out.push({ path, w, d: depth });
    if (depth > 1) return;
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]), ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
    for (let i = Math.floor(pts.length * .15); i < pts.length * .85; i += Math.max(6, Math.floor(pts.length / rnd(4, 7)))) {
      if (Math.random() > (depth ? .3 : .55)) continue;
      const a2 = ang + (Math.random() < .5 ? -1 : 1) * rnd(.3, .8), l2 = len * rnd(.14, .3) * (1 - i / pts.length * .6), s0 = pts[i];
      bolts(s0, [s0[0] + Math.cos(a2) * l2, s0[1] + Math.sin(a2) * l2], w * .55, depth + 1, out);
    }
  };
  const stroke = (path, w, a, d) => {
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (d < 2) { ctx.strokeStyle = `rgba(40,120,255,${.2 * a})`; ctx.lineWidth = w * 6; ctx.stroke(path); }
    ctx.strokeStyle = `rgba(110,190,255,${.6 * a})`; ctx.lineWidth = w * 2.6; ctx.stroke(path);
    ctx.strokeStyle = `rgba(225,243,255,${a})`; ctx.lineWidth = w; ctx.stroke(path);
  };
  const dirs = [-12, 192, -44, 224, 30].map(d => d * Math.PI / 180);       // five main bolts, wide to the sides
  const reach = (m, ang) => { const c = Math.cos(ang), s2 = Math.sin(ang), tx = c > 0 ? (W - m[0]) / c : c < 0 ? -m[0] / c : 1e9, ty = s2 > 0 ? (H - m[1]) / s2 : s2 < 0 ? -m[1] / s2 : 1e9; return Math.min(tx, ty, W * .75); };
  let shapes = [], lastGen = 0, t0 = 0;
  const go = () => {
    t0 = performance.now();
    (function frame(now) {
     try {
      const t = now - t0;
      if (t > TOTAL) { ctx.clearRect(0, 0, W, H); return done(); }
      const r = img.getBoundingClientRect(), a = [r.left + .468 * r.width, r.top + .378 * r.height], b = [r.left + .524 * r.width, r.top + .336 * r.height], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const g = ease(clamp((t - GROW0) / (GROW1 - GROW0), 0, 1)), fade = t > TOTAL - 350 ? clamp((TOTAL - t) / 350, 0, 1) : 1, gapLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (now - lastGen > 100) {                             // new bolt shapes ten times a second: that is the crackle
        lastGen = now; shapes = [];
        const small = []; bolts(a, b, 1, 1, small); if (Math.random() < .6) bolts(a, b, .8, 2, small); shapes.push(...small.map(s => ({ ...s, kind: 'gap' })));
        dirs.forEach((d, i) => {
          if (t < GROW0 + i * 170) return;
          const ang = d + rnd(-.1, .1), L = gapLen * 1.2 + (reach(mid, ang) - gapLen * 1.2) * g;
          const out = []; bolts(mid, [mid[0] + Math.cos(ang) * L, mid[1] + Math.sin(ang) * L], 2.1, 0, out); shapes.push(...out.map(s => ({ ...s, kind: 'main' })));
        });
      }
      ctx.clearRect(0, 0, W, H); ctx.globalCompositeOperation = 'lighter';
      const R = r.width * .09 + W * .2 * g, glow = ctx.createRadialGradient(mid[0], mid[1], 0, mid[0], mid[1], R);
      glow.addColorStop(0, `rgba(235,248,255,${(.55 + .3 * g) * fade})`); glow.addColorStop(.25, `rgba(110,185,255,${.35 * fade})`); glow.addColorStop(1, 'rgba(30,100,255,0)');
      ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
      const fl = (.78 + Math.random() * .22) * fade;
      shapes.forEach(sh => stroke(sh.path, sh.w * (sh.kind === 'gap' ? .9 : 1) * (r.width / 280), fl * (sh.kind === 'gap' && g > .5 ? 1 - (g - .5) : 1), sh.d));
      ctx.globalCompositeOperation = 'source-over';
      requestAnimationFrame(frame);
     } catch (e) { done(); }
    })(performance.now());
  };
  if (img.complete) go(); else { img.addEventListener('load', go); setTimeout(done, 4000); }
}

/* ---------- start ---------- */
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
/* ---------- electric sparks on every tap or click ---------- */
(function zapInit() {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = document.createElement('canvas'); cv.id = 'zap'; document.body.appendChild(cv);
  const cx = cv.getContext('2d'); let W = 0, H = 0, dpr = 1, zs = [], raf = 0;
  const fit = () => { dpr = Math.min(window.devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; };
  fit(); addEventListener('resize', fit);
  function bolt(x, y, ang, len) {                 // short jagged arc
    const pts = [[x, y]], n = 7; let px = x, py = y, a = ang;
    for (let k = 1; k <= n; k++) { a += (Math.random() - 0.5) * 1.1; const l = len / n * (0.7 + Math.random() * 0.6); px += Math.cos(a) * l; py += Math.sin(a) * l; pts.push([px, py]); }
    return pts;
  }
  function burst(x, y) {
    const now = performance.now(), cnt = 3 + Math.floor(Math.random() * 3);
    for (let b = 0; b < cnt; b++) { const ang = Math.random() * 6.283, len = (26 + Math.random() * 38) * 0.85; zs.push({ t: now, life: 260 + Math.random() * 140, pts: bolt(x, y, ang, len) });
      const main = zs[zs.length - 1];
      [2, 4, 5].slice(0, Math.random() < 0.5 ? 2 : 3).forEach(ix => { const p = main.pts[ix]; zs.push({ t: now, life: 200 + Math.random() * 60, pts: bolt(p[0], p[1], ang + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.9), len * (0.45 + Math.random() * 0.2)) }); }); }
    zs.push({ t: now, life: 160, ring: [x, y] });
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function frame(now) {
    cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, W, H); cx.lineCap = 'round'; cx.lineJoin = 'round';
    zs = zs.filter(z => now - z.t < z.life);
    zs.forEach(z => { const f = 1 - (now - z.t) / z.life, flick = Math.random() < 0.25 ? 0.4 : 1;
      if (z.ring) { const g = cx.createRadialGradient(z.ring[0], z.ring[1], 0, z.ring[0], z.ring[1], 28); g.addColorStop(0, `rgba(190,235,255,${0.7 * f})`); g.addColorStop(1, 'rgba(39,169,184,0)'); cx.fillStyle = g; cx.beginPath(); cx.arc(z.ring[0], z.ring[1], 28, 0, 6.283); cx.fill(); return; }
      const path = new Path2D(); z.pts.forEach((p, i) => i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1]));
      cx.strokeStyle = `rgba(40,150,255,${0.35 * f * flick})`; cx.lineWidth = 6; cx.stroke(path);
      cx.strokeStyle = `rgba(120,200,255,${0.8 * f * flick})`; cx.lineWidth = 2.5; cx.stroke(path);
      cx.strokeStyle = `rgba(255,255,255,${f * flick})`; cx.lineWidth = 1; cx.stroke(path); });
    raf = zs.length ? requestAnimationFrame(frame) : 0; if (!raf) cx.clearRect(0, 0, W, H);
  }
  addEventListener('pointerdown', e => { if (document.getElementById('splash')) return; try { burst(e.clientX, e.clientY); } catch { } }, { passive: true, capture: true });
})();

splash();
render();
if (!$('#syncst')) { const el = document.createElement('button'); el.id = 'syncst'; el.type = 'button'; $('header.top').insertBefore(el, $('#whoami')); el.addEventListener('click', syncTap); }
setSync(wantDrive() ? 'busy' : 'off');
fetch('version.txt', { cache: 'no-store' }).then(r => r.ok ? r.text() : '').then(v => { v = v.trim(); if (v && v !== BUILD && !sessionStorage.getItem('zarch.reloaded')) { sessionStorage.setItem('zarch.reloaded', '1'); location.reload(); } }).catch(() => {});
loadGIS().catch(() => {});
if (wantDrive()) sync();
setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 25000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
addEventListener('online', sync);
})();
