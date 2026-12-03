#!/usr/bin/env python3
"""Generate an interactive, self-contained ER diagram (HTML) from db/schema.sql.

Usage: python3 db/build_erd.py  ->  dist/schema-erd.html
"""
import json
import pathlib

from schema_model import parse

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "dist" / "schema-erd.html"

# Column layout (left -> right) chosen so most foreign keys point sideways
LAYOUT = [
    ["ref.entity_type", "ref.transaction_category", "ref.transaction_type", "ref.allocation_method", "ref.cgt_category", "ref.cpi_index", "ref.tax_setting"],
    ["mst.fund", "mst.fund_financial_year", "mst.security", "mst.security_price", "mst.position"],
    ["trn.txn", "trn.txn_lot_allocation", "tax.tax_lot", "tax.tax_lot_movement"],
    ["tax.tax_calculation", "tax.tax_calculation_loss_application", "tax.cgt_event_line", "tax.capital_loss_ledger"],
    ["sec.permission_level", "sec.permission_capability", "sec.app_user", "sec.user_fund_access"],
    ["aud.audit_log", "aud.audit_log_field", "aud.activity_log"],
]
SCHEMAS = {
    "ref": ["Reference", "#64748b"], "mst": ["Master data", "#2563eb"], "trn": ["Transactions", "#0d9488"],
    "tax": ["Tax lots & results", "#7c3aed"], "sec": ["Users & permissions", "#d97706"], "aud": ["Audit trail", "#dc2626"],
}

NOTES = {
    "ref.entity_type": "Fund entity types (unit trust, discretionary, MIT, AMIT, super, company) with discount class and whether the 2027 CGT reform applies by default.",
    "ref.transaction_category": "Acquisition, Disposal, Cost Base Adjustment, Corporate Action.",
    "ref.transaction_type": "Transaction type catalogue: CGT event (A1, C2, E4, E10, G1), whether it creates or consumes a parcel, cost base effect and required inputs.",
    "ref.allocation_method": "Parcel allocation for disposals: FIFO, LIFO, HIFO, most tax-effective, specific ID.",
    "ref.cgt_category": "Gain buckets: discountable, non-discount, indexed (post-reform), capital loss.",
    "ref.cpi_index": "ABS CPI by quarter, used to index post-reform cost bases.",
    "ref.tax_setting": "Effective-dated tax parameters: reform date, market value reset date, discount rates, 30% minimum tax, loss order.",
    "mst.fund": "Fund / trust master: fund code, VPM ID, Investran ID, Aladdin ticker, entity type, FY end, opening carried-forward loss.",
    "mst.fund_financial_year": "Financial years per fund with status Open → Pending approval → Confirmed.",
    "mst.security": "Security master: VPM ID, Investran ID, Aladdin BCUSIP, ISIN, AMIT flag.",
    "mst.security_price": "Market values — one price per security per date. Holdings use the latest price on or before the as-at date.",
    "mst.position": "Fund × security holding with its own VPM / Investran IDs. Units and parcels come from transactions.",
    "trn.txn": "All transactions: acquisitions, disposals, cost base adjustments and corporate actions. Locked once the year is submitted or approved.",
    "trn.txn_lot_allocation": "Which parcels a disposal consumed, and how many units from each.",
    "tax.tax_lot": "Parcel (tax lot) with its own CGT acquisition date, cost base and the 2027 market value reset snapshot.",
    "tax.tax_lot_movement": "Every change to a parcel — acquire, dispose, cost base change, split, rollover, reform reset. Drives running balances.",
    "tax.tax_calculation": "Annual CGT calculation per fund-year with maker-checker status, gains by bucket, loss application, net capital gain and carried-forward loss.",
    "tax.tax_calculation_loss_application": "Method statement: losses applied to each gain bucket, in order.",
    "tax.cgt_event_line": "Realised CGT lines per parcel slice, incl. pre/post-reform segments and CPI index factors.",
    "tax.capital_loss_ledger": "Carried-forward capital loss roll-forward per confirmed year (closing = next year's opening).",
    "sec.permission_level": "View < Edit < Approval & Lock.",
    "sec.permission_capability": "Capabilities granted by each permission level (e.g. TXN_EDIT, TAX_APPROVE_LOCK).",
    "sec.app_user": "Users: SSO username, permission level, admin flag, all-funds flag, status.",
    "sec.user_fund_access": "Funds a restricted user can see and act on.",
    "aud.audit_log": "Append-only log of data changes with before/after JSON and a mandatory reason for delete / reject / reopen.",
    "aud.audit_log_field": "Field-level old → new values for each audited change.",
    "aud.activity_log": "Append-only user activity: sign-in/out, page views, exports, access denied.",
}

TEMPLATE = r"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Trust Tax — Schema ERD</title>
<style>
/* VOICE: technical reference, calm and precise
   IDEA: an engineer's schema blueprint you can trace with a finger
   PICTURE: the full table map, tap a table to light up its relationships
   COLOUR/TYPE: white sheet, one colour per schema; system sans + mono for columns
   LAYOUT: toolbar, full-width map, detail drawer, relationship list below */
:root{color-scheme:light dark;--bg:light-dark(#f4f6f9,#0f1722);--card:light-dark(#fff,#18222f);--ink:light-dark(#1c2733,#e5ebf2);--mut:light-dark(#66768a,#93a3b8);
  --bd:light-dark(#d8dfe8,#2b3949);--grid:light-dark(#e6ebf1,#1b2633);--hl:light-dark(#fff8db,#3a3215)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 -apple-system,"Segoe UI",Roboto,Arial,sans-serif;overflow-x:clip}
header{padding:16px max(3vw,14px) 10px}
h1{margin:0;font-size:22px;font-weight:650;letter-spacing:-.01em}
.sub{color:var(--mut);margin-top:3px}
.legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:10px;font-size:13px}
.legend span{display:inline-flex;align-items:center;gap:6px}.legend i{width:12px;height:12px;border-radius:3px;display:inline-block}
.bar{position:sticky;top:0;z-index:5;display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px max(3vw,14px);background:var(--card);border-block:1px solid var(--bd)}
.bar input{flex:1 1 220px;font:inherit;font-size:16px;padding:8px 10px;border:1px solid var(--bd);border-radius:6px;background:var(--bg);color:var(--ink)}
button{font:inherit;min-height:38px;padding:6px 12px;border:1px solid var(--bd);border-radius:6px;background:var(--card);color:var(--ink);cursor:pointer}
button:hover{border-color:#2563eb}button.on{background:#2563eb;border-color:#2563eb;color:#fff}
button:focus-visible,.tbl:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
.seg{display:inline-flex}.seg button{border-radius:0}.seg button:first-child{border-radius:6px 0 0 6px}.seg button:last-child{border-radius:0 6px 6px 0;margin-left:-1px}
.zoom{color:var(--mut);font-variant-numeric:tabular-nums;width:46px;text-align:center}
#vp{position:relative;overflow:auto;height:min(78vh,900px);background-color:var(--bg);background-image:radial-gradient(var(--grid) 1px,transparent 1px);background-size:18px 18px;cursor:grab;touch-action:pan-x pan-y}
#vp.drag{cursor:grabbing}
#sizer{position:relative}
#world{position:absolute;left:0;top:0;transform-origin:0 0}
svg#links{position:absolute;left:0;top:0;overflow:visible;pointer-events:none}
.tbl{position:absolute;width:272px;background:var(--card);border:1px solid var(--bd);border-radius:8px;box-shadow:0 1px 2px rgba(0,0,0,.06);cursor:pointer;transition:opacity .15s,box-shadow .15s}
.tbl .h{padding:7px 10px;border-radius:7px 7px 0 0;color:#fff;font-weight:650;font-size:13.5px;display:flex;justify-content:space-between;gap:6px}
.tbl .h small{opacity:.8;font-weight:500}
.tbl ul{list-style:none;margin:0;padding:3px 0}
.tbl li{display:flex;gap:6px;align-items:center;padding:2px 10px;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:nowrap}
.tbl li .n{overflow:hidden;text-overflow:ellipsis}.tbl li .t{margin-left:auto;color:var(--mut);font-size:11px}
.k{display:inline-block;width:22px;font-size:10px;font-weight:700;text-align:center;border-radius:3px;flex:none}
.k.pk{background:#fde68a;color:#78350f}.k.fk{background:#dbeafe;color:#1e3a8a}.k.uq{background:#e2e8f0;color:#334155}.k.no{opacity:0}
.tbl li.more{color:var(--mut);font-family:inherit;font-style:italic}
.tbl li.hit{background:var(--hl)}
.dim .tbl:not(.lit){opacity:.22}
.tbl.sel{box-shadow:0 0 0 3px #2563eb,0 8px 24px rgba(37,99,235,.25)}
path.l{fill:none;stroke-width:1.4;opacity:.55}
.dim path.l{opacity:.06}.dim path.l.lit{opacity:1;stroke-width:2.4}
#drawer{position:fixed;right:12px;top:70px;width:min(380px,calc(100vw - 24px));max-height:calc(100vh - 90px);overflow:auto;background:var(--card);border:1px solid var(--bd);border-radius:10px;box-shadow:0 18px 50px rgba(0,0,0,.22);z-index:9;display:none}
#drawer.open{display:block}
#drawer .dh{padding:12px 14px;color:#fff;border-radius:9px 9px 0 0;display:flex;align-items:flex-start;gap:8px}
#drawer .dh b{font-size:16px}#drawer .dh button{margin-left:auto;min-height:30px;background:rgba(255,255,255,.18);color:#fff;border:0}
#drawer .db{padding:12px 14px}
#drawer p{margin:0 0 10px;color:var(--mut)}
#drawer h3{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--mut);margin:14px 0 6px}
table{border-collapse:collapse;width:100%}
td,th{text-align:left;padding:5px 6px;border-bottom:1px solid var(--bd);vertical-align:top}
th{font-size:12px;color:var(--mut);font-weight:600}
td.m{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
a.j{color:#2563eb;cursor:pointer;text-decoration:none;overflow-wrap:anywhere}
#drawer td:last-child{white-space:nowrap}a.j:hover{text-decoration:underline}
.band{padding:22px max(3vw,14px)}
.band h2{font-size:17px;margin:0 0 10px}
.scroll{overflow-x:auto;background:var(--card);border:1px solid var(--bd);border-radius:8px}
.objs{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:8px}
.objs div{background:var(--card);border:1px solid var(--bd);border-radius:8px;padding:8px 10px;font-size:13px}
.objs div span{color:var(--mut);font-size:12px;display:block}
.note{color:var(--mut);font-size:13px}
@media(max-width:600px){#vp{height:68vh}#drawer{top:auto;bottom:0;right:0;left:0;width:100%;max-height:70vh;border-radius:14px 14px 0 0}h1{font-size:19px}}
</style>
</head>
<body>
<header>
  <h1>Trust Tax — database schema</h1>
  <div class="sub" id="stats"></div>
  <div class="legend" id="legend"></div>
</header>
<div class="bar">
  <input id="q" type="search" placeholder="Find a table or column…" autocomplete="off">
  <div class="seg"><button id="mKeys" class="on">Keys only</button><button id="mAll">All columns</button></div>
  <button id="zo" aria-label="Zoom out">−</button><span class="zoom" id="zl">100%</span><button id="zi" aria-label="Zoom in">+</button><button id="zf">Fit</button>
  <button id="clr">Clear focus</button>
</div>
<div id="vp"><div id="sizer"><div id="world"><svg id="links"></svg></div></div></div>
<aside id="drawer" aria-live="polite"></aside>
<section class="band"><h2>Relationships (foreign keys)</h2><div class="scroll"><table id="rel"></table></div></section>
<section class="band"><h2>Views, functions &amp; triggers</h2><div class="objs" id="objs"></div>
  <p class="note">Generated from <code>db/schema.sql</code> by <code>db/build_erd.py</code> — regenerate after schema changes. Tap a table to highlight its relationships; tap a key column to jump to the table it references.</p></section>
<script>
{
const M = __MODEL__;
const LAYOUT = __LAYOUT__;
const SC = __SCHEMAS__;
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const T = Object.fromEntries(M.tables.map((t) => [t.name, t]));
const W = 272, GX = 120, GY = 30, X0 = 30, Y0 = 30;
let mode = 'keys', zoom = 1, focus = null, query = '';
const world = document.getElementById('world'), svg = document.getElementById('links'), vp = document.getElementById('vp'), sizer = document.getElementById('sizer');

document.getElementById('stats').textContent = `${M.tables.length} tables · ${M.fks.length} foreign keys · ${M.objects.length} views, functions & triggers · SQL Server (T-SQL)`;
document.getElementById('legend').innerHTML = Object.entries(SC).map(([k, [l, c]]) => `<span><i style="background:${c}"></i>${esc(l)} <code>${k}</code></span>`).join('');

const keyOf = (c) => c.pk ? ['pk', 'PK'] : c.fk ? ['fk', 'FK'] : c.unique ? ['uq', 'UQ'] : ['no', ''];
const shown = (t) => mode === 'all' ? t.columns : t.columns.filter((c) => c.pk || c.fk);

function build() {
  world.querySelectorAll('.tbl').forEach((e) => e.remove());
  for (const t of M.tables) {
    const cols = shown(t), hidden = t.columns.length - cols.length, col = SC[t.schema][1];
    const d = document.createElement('div');
    d.className = 'tbl'; d.tabIndex = 0; d.dataset.t = t.name;
    d.innerHTML = `<div class="h" style="background:${col}"><span>${esc(t.table)}</span><small>${esc(t.schema)}</small></div><ul>${cols.map((c) => {
      const [k, kl] = keyOf(c);
      return `<li data-c="${esc(c.name)}"${c.fk ? ` data-fk="${esc(c.fk)}"` : ''}><span class="k ${k}">${kl}</span><span class="n">${esc(c.name)}</span><span class="t">${esc(c.type.toLowerCase())}</span></li>`;
    }).join('')}${hidden ? `<li class="more">+ ${hidden} more column${hidden > 1 ? 's' : ''}</li>` : ''}</ul>`;
    world.appendChild(d);
  }
  place();
}

function place() {
  let maxH = 0;
  LAYOUT.forEach((list, ci) => {
    let y = Y0;
    for (const name of list) {
      const el = world.querySelector(`.tbl[data-t="${name}"]`);
      if (!el) continue;
      el.style.left = (X0 + ci * (W + GX)) + 'px'; el.style.top = y + 'px';
      y += el.offsetHeight + GY;
    }
    maxH = Math.max(maxH, y);
  });
  const WW = X0 * 2 + LAYOUT.length * W + (LAYOUT.length - 1) * GX;
  world.style.width = WW + 'px'; world.style.height = maxH + 'px';
  svg.setAttribute('width', WW); svg.setAttribute('height', maxH);
  world.dataset.w = WW; world.dataset.h = maxH;
  applyZoom(); draw(); paint();
}

function rowY(el, col) {
  const li = el.querySelector(`li[data-c="${col}"]`) || el.querySelector('.h');
  return el.offsetTop + li.offsetTop + li.offsetHeight / 2;
}

function draw() {
  const lanes = {};
  let out = `<defs>${Object.entries(SC).map(([k, [, c]]) => `
    <marker id="one-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto"><path d="M7 1 V9 M4 1 V9" stroke="${c}" stroke-width="1.4"/></marker>
    <marker id="many-${k}" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="11" markerHeight="11" orient="auto-start-reverse"><path d="M11 1 L1 6 L11 11 M11 6 H1" fill="none" stroke="${c}" stroke-width="1.3"/></marker>`).join('')}</defs>`;
  M.fks.forEach((f, i) => {
    const a = world.querySelector(`.tbl[data-t="${f.from}"]`), b = world.querySelector(`.tbl[data-t="${f.to}"]`);
    if (!a || !b) return;
    const k = T[f.to].schema, color = SC[k][1];
    const y1 = rowY(a, f.col), y2 = rowY(b, f.toCol);
    const ax = a.offsetLeft, bx = b.offsetLeft;
    let d;
    if (f.from === f.to || ax === bx) {
      const lane = (lanes[ax] = (lanes[ax] || 0) + 1);
      const x = ax + W, bend = 18 + (lane % 6) * 9;
      d = `M${x} ${y1} C${x + bend * 2} ${y1}, ${x + bend * 2} ${y2}, ${x} ${y2}`;
    } else if (bx > ax) {
      const x1 = ax + W, x2 = bx, dx = Math.max(40, (x2 - x1) / 2);
      d = `M${x1} ${y1} C${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
    } else {
      const x1 = ax, x2 = bx + W, dx = Math.max(40, (x1 - x2) / 2);
      d = `M${x1} ${y1} C${x1 - dx} ${y1}, ${x2 + dx} ${y2}, ${x2} ${y2}`;
    }
    out += `<path class="l" data-i="${i}" d="${d}" stroke="${color}" marker-start="url(#many-${k})" marker-end="url(#one-${k})"/>`;
  });
  svg.innerHTML = out;
}

function neighbours(name) {
  const s = new Set([name]);
  M.fks.forEach((f) => { if (f.from === name) s.add(f.to); if (f.to === name) s.add(f.from); });
  return s;
}

function paint() {
  const lit = focus ? neighbours(focus) : null;
  vp.classList.toggle('dim', !!focus);
  world.querySelectorAll('.tbl').forEach((el) => {
    el.classList.toggle('lit', !!lit && lit.has(el.dataset.t));
    el.classList.toggle('sel', el.dataset.t === focus);
    el.querySelectorAll('li[data-c]').forEach((li) => li.classList.toggle('hit', !!query && (li.dataset.c.toLowerCase().includes(query))));
  });
  svg.querySelectorAll('path.l').forEach((p) => { const f = M.fks[p.dataset.i]; p.classList.toggle('lit', !!focus && (f.from === focus || f.to === focus)); });
}

function applyZoom() {
  world.style.transform = `scale(${zoom})`;
  sizer.style.width = (world.dataset.w * zoom) + 'px'; sizer.style.height = (world.dataset.h * zoom) + 'px';
  document.getElementById('zl').textContent = Math.round(zoom * 100) + '%';
}
function setZoom(z, keepCenter) {
  const cx = (vp.scrollLeft + vp.clientWidth / 2) / zoom, cy = (vp.scrollTop + vp.clientHeight / 2) / zoom;
  zoom = Math.min(1.6, Math.max(0.25, Math.round(z * 100) / 100)); applyZoom();
  if (keepCenter !== false) { vp.scrollLeft = cx * zoom - vp.clientWidth / 2; vp.scrollTop = cy * zoom - vp.clientHeight / 2; }
}
function fit() { setZoom(Math.min(1, (vp.clientWidth - 10) / world.dataset.w), false); vp.scrollTo(0, 0); }

function scrollToTable(name) {
  const el = world.querySelector(`.tbl[data-t="${name}"]`); if (!el) return;
  vp.scrollTo({ left: el.offsetLeft * zoom - vp.clientWidth / 2 + (W * zoom) / 2, top: el.offsetTop * zoom - 40, behavior: 'smooth' });
}

function open(name) {
  focus = name; paint();
  const t = T[name], c = SC[t.schema][1];
  const outs = M.fks.filter((f) => f.from === name), ins = M.fks.filter((f) => f.to === name);
  const dr = document.getElementById('drawer');
  dr.innerHTML = `<div class="dh" style="background:${c}"><div><b>${esc(t.table)}</b><br><small>${esc(t.name)} · ${esc(SC[t.schema][0])}</small></div><button id="dx" aria-label="Close">✕</button></div>
    <div class="db">${t.note ? `<p>${esc(t.note)}</p>` : ''}
    <h3>Columns (${t.columns.length})</h3><table><tr><th>Column</th><th>Type</th><th>Key</th></tr>${t.columns.map((col) => `<tr><td class="m">${esc(col.name)}${col.nullable ? '' : ' <span style="color:var(--mut)">*</span>'}</td><td class="m">${esc(col.type.toLowerCase())}</td><td>${col.pk ? 'PK ' : ''}${col.fk ? `<a class="j" style="white-space:nowrap" title="${esc(col.fk)}" data-go="${esc(col.fk)}">→ ${esc(col.fk.split('.')[1])}</a>` : col.unique ? 'UQ' : ''}</td></tr>`).join('')}</table>
    <p style="margin-top:6px;font-size:12px">* not null</p>
    <h3>References (${outs.length})</h3>${outs.length ? outs.map((f) => `<div><code>${esc(f.col)}</code> → <a class="j" data-go="${esc(f.to)}">${esc(f.to)}</a>.<code>${esc(f.toCol)}</code></div>`).join('') : '<p>None</p>'}
    <h3>Referenced by (${ins.length})</h3>${ins.length ? ins.map((f) => `<div><a class="j" data-go="${esc(f.from)}">${esc(f.from)}</a>.<code>${esc(f.col)}</code></div>`).join('') : '<p>None</p>'}</div>`;
  dr.classList.add('open');
  dr.querySelector('#dx').onclick = clear;
  dr.querySelectorAll('[data-go]').forEach((a) => a.onclick = () => { open(a.dataset.go); scrollToTable(a.dataset.go); });
}
function clear() { focus = null; paint(); document.getElementById('drawer').classList.remove('open'); }

world.addEventListener('click', (e) => {
  const li = e.target.closest('li[data-fk]');
  if (li && li.closest('.tbl').dataset.t === focus) { open(li.dataset.fk); scrollToTable(li.dataset.fk); return; }
  const t = e.target.closest('.tbl'); if (t) open(t.dataset.t);
});
world.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('tbl')) open(e.target.dataset.t); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') clear(); });
document.getElementById('mKeys').onclick = () => { mode = 'keys'; document.getElementById('mKeys').classList.add('on'); document.getElementById('mAll').classList.remove('on'); build(); };
document.getElementById('mAll').onclick = () => { mode = 'all'; document.getElementById('mAll').classList.add('on'); document.getElementById('mKeys').classList.remove('on'); build(); };
document.getElementById('zi').onclick = () => setZoom(zoom + 0.1);
document.getElementById('zo').onclick = () => setZoom(zoom - 0.1);
document.getElementById('zf').onclick = fit;
document.getElementById('clr').onclick = clear;
const qEl = document.getElementById('q');
qEl.addEventListener('input', () => { query = qEl.value.trim().toLowerCase(); paint(); });
qEl.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !query) return;
  const t = M.tables.find((x) => x.name.toLowerCase().includes(query)) || M.tables.find((x) => x.columns.some((c) => c.name.toLowerCase().includes(query)));
  if (t) { if (mode === 'keys' && !t.name.toLowerCase().includes(query)) document.getElementById('mAll').click(); open(t.name); scrollToTable(t.name); }
});

// drag to pan (mouse); touch uses native scrolling
let drag = null;
vp.addEventListener('mousedown', (e) => { if (e.target.closest('.tbl')) return; drag = { x: e.clientX, y: e.clientY, l: vp.scrollLeft, t: vp.scrollTop }; vp.classList.add('drag'); });
window.addEventListener('mousemove', (e) => { if (!drag) return; vp.scrollLeft = drag.l - (e.clientX - drag.x); vp.scrollTop = drag.t - (e.clientY - drag.y); });
window.addEventListener('mouseup', () => { drag = null; vp.classList.remove('drag'); });

document.getElementById('rel').innerHTML = `<tr><th>From table</th><th>Column</th><th></th><th>To table</th><th>Column</th></tr>` +
  M.fks.map((f) => `<tr><td><a class="j" data-go="${esc(f.from)}">${esc(f.from)}</a></td><td class="m">${esc(f.col)}</td><td>→</td><td><a class="j" data-go="${esc(f.to)}">${esc(f.to)}</a></td><td class="m">${esc(f.toCol)}</td></tr>`).join('');
document.getElementById('rel').addEventListener('click', (e) => { const a = e.target.closest('[data-go]'); if (a) { open(a.dataset.go); scrollToTable(a.dataset.go); vp.scrollIntoView({ behavior: 'smooth' }); } });
document.getElementById('objs').innerHTML = M.objects.map((o) => `<div><code>${esc(o.name)}</code><span>${esc(o.kind.toLowerCase())}</span></div>`).join('');

build();
if (vp.clientWidth < world.dataset.w) fit();
}
</script>
</body>
</html>
"""

if __name__ == "__main__":
    model = parse()
    for t in model["tables"]:
        t["note"] = NOTES.get(t["name"], t["note"])
    laid = {n for col in LAYOUT for n in col}
    missing = [t["name"] for t in model["tables"] if t["name"] not in laid]
    if missing:  # any new table goes into an extra column so nothing is dropped
        LAYOUT.append(missing)
    html = (TEMPLATE.replace("__MODEL__", json.dumps(model).replace("</", "<\\/"))
            .replace("__LAYOUT__", json.dumps(LAYOUT)).replace("__SCHEMAS__", json.dumps(SCHEMAS)))
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(html, encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size / 1024:.0f} KB, {len(model['tables'])} tables, {len(model['fks'])} FKs)")
