/* Trust Tax — Transactions & Disposal pages */
(function () {
  'use strict';
  const { esc, money, units, date, badge, pageHead, table, field, readForm, toast, qs } = UI;
  const E = Engine;
  const TT = E.TX_TYPES;

  function typeOptions(filter) {
    const groups = {};
    for (const [k, v] of Object.entries(TT)) { if (filter && !filter(k, v)) continue; (groups[v.cat] = groups[v.cat] || []).push([k, `${v.label}${v.cgt && v.cgt !== '—' ? ` (${v.cgt})` : ''}`]); }
    return Object.entries(groups).map(([g, o]) => ({ group: g, options: o }));
  }

  function txAmount(t) {
    const T = TT[t.type] || {};
    if (T.cat === 'Acquisition') return (t.units || 0) * (t.price || 0) + Number(t.fees || 0);
    if (T.disposal) return t.type === 'WRITE_OFF' ? 0 : (t.units || 0) * (t.price || 0) - Number(t.fees || 0);
    return t.amount;
  }

  /* ======================= TRANSACTION LIST (by fund) ======================= */
  App.route(/^\/transactions$/, (main, _, q) => {
    const S = App.S;
    const st = { fund: App.fundId(q), type: q.type || '', position: q.position || '', from: q.from || '', to: q.to || '' };
    const draw = () => {
      const fund = App.fund(st.fund);
      const rows = S.transactions.filter((t) => t.fundId === st.fund && (!st.type || t.type === st.type || (st.type.startsWith('cat:') && TT[t.type].cat === st.type.slice(4)))
        && (!st.position || t.positionId === st.position) && (!st.from || t.tradeDate >= st.from) && (!st.to || t.tradeDate <= st.to));
      const cats = [...new Set(Object.values(TT).map((v) => v.cat))];
      main.innerHTML = pageHead({ crumbs: [['Transactions']], title: 'Transactions', sub: `By fund — ${esc(fund.name)}`,
        actions: App.can('EDIT', st.fund) ? `<a class="btn" href="#/disposal?fund=${st.fund}">Disposal wizard</a><a class="btn primary" href="#/transactions/new?fund=${st.fund}">+ New Transaction</a>` : '' }) + `
      <div class="panel">${App.fundBar(st.fund, `
        <label>Position<select id="fPos"><option value="">All positions</option>${App.posOptions(st.fund).map((o) => `<option value="${o[0]}" ${o[0] === st.position ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>
        <label>Type<select id="fType"><option value="">All types</option>${cats.map((c) => `<option value="cat:${c}" ${st.type === 'cat:' + c ? 'selected' : ''}>All ${c}</option>`).join('')}
          ${Object.entries(TT).map(([k, v]) => `<option value="${k}" ${st.type === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
        <label>From<input type="date" id="fFrom" value="${st.from}"></label><label>To<input type="date" id="fTo" value="${st.to}"></label>`)}
      <div id="t"></div></div>`;
      App.bindFundBar(main, (v) => { st.fund = v; st.position = ''; draw(); });
      main.querySelector('#fPos').onchange = (e) => { st.position = e.target.value; draw(); };
      main.querySelector('#fType').onchange = (e) => { st.type = e.target.value; draw(); };
      main.querySelector('#fFrom').onchange = (e) => { st.from = e.target.value; draw(); };
      main.querySelector('#fTo').onchange = (e) => { st.to = e.target.value; draw(); };
      table(main.querySelector('#t'), {
        rows, sort: 0, sortDir: -1, href: (t) => `/transactions/${t.id}`, empty: 'No transactions for this filter.',
        columns: [
          { key: 'tradeDate', label: 'Trade date', sort: (t) => t.tradeDate + String(t.seq).padStart(8, '0'), fmt: (t) => date(t.tradeDate) },
          { key: 'id', label: 'Txn ID', fmt: (t) => `<span class="mono">${t.id}</span>` },
          { key: 'type', label: 'Type', text: (t) => TT[t.type].label, fmt: (t) => App.txBadge(t.type) },
          { label: 'Position', sort: (t) => (App.pos(t.positionId) || {}).name, text: (t) => (App.pos(t.positionId) || {}).name, fmt: (t) => App.posLink(t.positionId) },
          { key: 'units', label: 'Units', r: true, fmt: (t) => t.units != null ? units(t.units) : (t.ratio != null ? `ratio ${t.ratio}` : '—') },
          { key: 'price', label: 'Price', r: true, fmt: (t) => t.price != null ? money(t.price, { dp: 4 }) : '—' },
          { key: 'fees', label: 'Fees', r: true, fmt: (t) => t.fees ? money(t.fees) : '—' },
          { label: 'Amount', r: true, sort: txAmount, fmt: (t) => money(txAmount(t)) },
          { key: 'cgtDate', label: 'CGT date', fmt: (t) => TT[t.type].cat === 'Acquisition' ? date(t.cgtDate || t.tradeDate) : '<span class="muted">—</span>' },
          { key: 'allocMethod', label: 'Lot method', fmt: (t) => TT[t.type].disposal ? esc(t.allocMethod || 'FIFO') : '' },
          { key: 'reference', label: 'Reference' },
        ],
      });
    };
    draw();
  });

  /* ======================= NEW / EDIT TRANSACTION ======================= */
  function txForm(main, t, q) {
    const S = App.S, isNew = !t;
    t = t || { fundId: App.fundId(q), positionId: q.position || '', type: q.type || 'PURCHASE', tradeDate: UI.today(), settleDate: '', fees: 0 };
    main.innerHTML = pageHead({ crumbs: [['Transactions', '#/transactions'], [isNew ? 'New' : t.id]], title: isNew ? 'Create Transaction' : `Edit Transaction ${t.id}` }) + `
    <div class="grid2" style="grid-template-columns: 2fr 1fr">
      <form class="panel" id="frm"><div class="bd"><div class="form">
        ${field({ name: 'fundId', label: 'Fund', type: 'select', required: true, value: t.fundId, options: App.fundOptions(), readonly: !isNew })}
        ${field({ name: 'type', label: 'Transaction Type', type: 'select', required: true, blank: false, value: t.type, options: typeOptions(), readonly: !isNew })}
        ${field({ name: 'positionId', label: 'Position', type: 'select', required: true, value: t.positionId, options: App.posOptions(t.fundId), help: '<a href="#" id="newPos">+ create position</a>' })}
        <div></div>
        ${field({ name: 'tradeDate', label: 'Trade / Event Date', type: 'date', required: true, value: t.tradeDate })}
        ${field({ name: 'settleDate', label: 'Settlement Date', type: 'date', value: t.settleDate })}
        ${field({ name: 'units', label: 'Units', type: 'number', value: t.units, attr: 'data-k="units"' })}
        ${field({ name: 'price', label: 'Price per unit', type: 'number', value: t.price, attr: 'data-k="price"' })}
        ${field({ name: 'fees', label: 'Brokerage / incidental costs', type: 'number', value: t.fees, attr: 'data-k="fees"' })}
        ${field({ name: 'amount', label: 'Amount (total, AUD)', type: 'number', value: t.amount, attr: 'data-k="amount"' })}
        ${field({ name: 'ratio', label: 'Ratio (new units per 1 held)', type: 'number', value: t.ratio, attr: 'data-k="ratio"' })}
        ${field({ name: 'cbPct', label: 'Cost base % to new entity', type: 'number', value: t.cbPct, attr: 'data-k="cbPct"' })}
        ${field({ name: 'targetPositionId', label: 'Target position (new security)', type: 'select', value: t.targetPositionId, options: App.posOptions(t.fundId), attr: 'data-k="targetPositionId"' })}
        ${field({ name: 'cgtDate', label: 'CGT acquisition date (override)', type: 'date', value: t.cgtDate, help: 'Leave blank = trade date', attr: 'data-k="cgtDate"' })}
        ${field({ name: 'reference', label: 'Reference', value: t.reference, placeholder: 'Contract note / AMMA / corporate action ref' })}
        ${field({ name: 'comments', label: 'Comments', value: t.comments })}
        <div class="f full" id="calc"></div>
      </div></div>
      <div class="form-actions"><a class="btn" href="#/transactions">Cancel</a><button class="btn primary" id="save">${isNew ? 'Post Transaction' : 'Save Changes'}</button></div></form>
      <div><div class="panel"><div class="hd">Tax treatment</div><div class="bd" id="help"></div></div>
        <div class="panel"><div class="hd">Current parcels in position</div><div class="bd flush" id="cur"></div></div></div>
    </div>`;
    const frm = main.querySelector('#frm');
    const show = () => {
      const T = TT[frm.type.value];
      main.querySelectorAll('[data-k]').forEach((d) => d.style.display = T.fields.includes(d.dataset.k) ? '' : 'none');
      main.querySelector('#help').innerHTML = `<p><b>${esc(T.label)}</b> ${badge(T.cat)} ${T.cgt && T.cgt !== '—' ? badge('CGT event ' + T.cgt, 'blue') : ''}</p><p>${esc(T.desc)}</p>
        ${T.disposal ? `<div class="alert warn">Disposals should be generated from the <a href="#/disposal?fund=${frm.fundId.value}&position=${frm.positionId.value}&type=${frm.type.value}">Disposal page</a> so that parcels are allocated (FIFO / LIFO / most tax-effective). Posting here uses FIFO.</div>` : ''}
        ${T.cat === 'Cost Base Adjustment' ? '<p class="muted">Amount is apportioned across open parcels pro-rata by units held at the event date.</p>' : ''}`;
      const u = Number(frm.units.value || 0), pr = Number(frm.price.value || 0), fe = Number(frm.fees.value || 0);
      main.querySelector('#calc').innerHTML = T.cat === 'Acquisition' ? `<div class="help">Cost base of new parcel = ${units(u)} × ${money(pr, { dp: 4 })} + ${money(fe)} = <b>${money(u * pr + fe)}</b></div>`
        : T.disposal ? `<div class="help">Net capital proceeds = <b>${money(frm.type.value === 'WRITE_OFF' ? 0 : u * pr - fe)}</b></div>` : '';
      const pid = frm.positionId.value;
      if (pid && frm.tradeDate.value) {
        const st = E.replayFund(S, frm.fundId.value, frm.tradeDate.value, { excludeTxId: t.id });
        const lots = st.lots.filter((l) => l.positionId === pid);
        table(main.querySelector('#cur'), { search: false, rows: lots, empty: 'No parcels held at this date',
          columns: [{ key: 'cgtDate', label: 'CGT date', fmt: (l) => date(l.cgtDate) }, { key: 'units', label: 'Units', r: true, fmt: (l) => UI.units(l.units) }, { key: 'costBase', label: 'Cost base', r: true, fmt: (l) => money(l.costBase) }] });
      } else main.querySelector('#cur').innerHTML = '<div class="empty">Select a position</div>';
    };
    frm.addEventListener('input', show); frm.addEventListener('change', show);
    frm.fundId.onchange = () => {
      const opts = App.posOptions(frm.fundId.value);
      const html = `<option value="">— Select —</option>` + opts.map((o) => `<option value="${o[0]}">${esc(o[1])}</option>`).join('');
      frm.positionId.innerHTML = html; frm.targetPositionId.innerHTML = html; show();
    };
    main.querySelector('#newPos').onclick = (e) => { e.preventDefault(); location.hash = `#/positions/new?fund=${frm.fundId.value}`; };
    show();
    frm.onsubmit = (e) => {
      e.preventDefault();
      const v = readForm(frm);
      const T = TT[v.type || t.type];
      if (!isNew) { v.fundId = t.fundId; v.type = t.type; }
      if (!App.can('EDIT', v.fundId)) return App.deny(main, 'EDIT', 'Transactions in this fund');
      const errs = [];
      if (Store.isLocked(S, v.fundId, v.tradeDate) || (!isNew && Store.isLocked(S, t.fundId, t.tradeDate))) errs.push('The financial year for this date has a confirmed tax calculation — reopen it in Tax History first.');
      if (T.fields.includes('units') && !(v.units > 0)) errs.push('Units must be greater than zero.');
      if (T.fields.includes('price') && T.cat === 'Acquisition' && !(v.price >= 0)) errs.push('Price is required.');
      if (T.fields.includes('amount') && !v.amount) errs.push('Amount is required.');
      if (T.fields.includes('ratio') && !(v.ratio > 0)) errs.push('Ratio must be greater than zero.');
      if (T.fields.includes('targetPositionId') && !v.targetPositionId) errs.push('Target position is required.');
      if (T.fields.includes('targetPositionId') && v.targetPositionId === v.positionId) errs.push('Target position must differ from source.');
      if (errs.length) return toast(errs[0], true);
      for (const k of ['units', 'price', 'fees', 'amount', 'ratio', 'cbPct', 'targetPositionId', 'cgtDate']) if (!T.fields.includes(k)) v[k] = null;
      if (!v.settleDate) v.settleDate = v.tradeDate;
      if (T.disposal) v.allocMethod = v.allocMethod || t.allocMethod || 'FIFO';
      const before = isNew ? null : JSON.parse(JSON.stringify(t));
      if (isNew) {
        v.id = Store.nextId(S, 'TXN', 6); v.seq = S.counters.TXN; v.status = 'Posted'; v.createdAt = new Date().toISOString(); v.createdBy = App.user().username;
        S.transactions.push(v);
      } else { delete v.allocations; Object.assign(t, v); t.allocations = T.disposal ? null : t.allocations; t.updatedAt = new Date().toISOString(); t.updatedBy = App.user().username; }
      const after = isNew ? v : t;
      App.audit(isNew ? 'CREATE' : 'UPDATE', 'Transaction', after.id, `${T.label} ${after.units != null ? after.units + ' units' : after.amount != null ? after.amount : ''} — ${(App.pos(after.positionId) || {}).name} on ${after.tradeDate}`, { fundId: after.fundId, before, after });
      App.save(); toast(`Transaction ${isNew ? v.id + ' posted' : 'saved'}`);
      location.hash = `#/transactions/${isNew ? v.id : t.id}`;
    };
  }
  App.route(/^\/transactions\/new$/, (main, _, q) => txForm(main, null, q), 'EDIT');
  App.route(/^\/transactions\/([^/]+)\/edit$/, (main, [id], q) => { const t = App.S.transactions.find((x) => x.id === id); return t && App.can('EDIT', t.fundId) ? txForm(main, t, q) : App.deny(main, 'EDIT', 'Editing this transaction'); }, 'EDIT');

  App.route(/^\/transactions\/([^/]+)$/, (main, [id]) => {
    const S = App.S, t = S.transactions.find((x) => x.id === id);
    if (!t) { main.innerHTML = '<div class="empty">Transaction not found</div>'; return; }
    if (!App.canSeeFund(t.fundId)) return App.deny(main, 'VIEW', 'This transaction');
    const T = TT[t.type], f = App.fund(t.fundId);
    const st = E.replayFund(S, t.fundId, t.tradeDate);
    const lines = st.lines.filter((l) => l.txId === t.id);
    const led = st.ledger.find((l) => l.txId === t.id && l.positionId === t.positionId);
    const locked = Store.isLocked(S, t.fundId, t.tradeDate);
    main.innerHTML = pageHead({ crumbs: [['Transactions', '#/transactions?fund=' + t.fundId], [t.id]], title: `${T.label} — ${(App.pos(t.positionId) || {}).name}`, sub: `${esc(t.id)} · ${App.fundLink(f.id)} · ${date(t.tradeDate)} ${locked ? badge('FY confirmed — locked', 'blue') : ''}`,
      actions: App.historyLink('Transaction', t.id) + (locked || !App.can('EDIT', t.fundId) ? '' : `<button class="btn danger" id="del">Delete</button><a class="btn primary" href="#/transactions/${t.id}/edit">Edit</a>`) }) + `
    <div class="grid2">
      <div class="panel"><div class="hd">Details</div><div class="bd"><dl class="kv">
        <dt>Type</dt><dd>${App.txBadge(t.type)} ${T.cgt !== '—' ? badge('CGT ' + T.cgt, 'blue') : ''}</dd>
        <dt>Position</dt><dd>${App.posLink(t.positionId)}</dd>
        <dt>Trade / settle</dt><dd>${date(t.tradeDate)} / ${date(t.settleDate)}</dd>
        ${t.units != null ? `<dt>Units</dt><dd>${units(t.units)}</dd>` : ''}
        ${t.price != null ? `<dt>Price</dt><dd>${money(t.price, { dp: 4 })}</dd>` : ''}
        ${t.fees ? `<dt>Fees</dt><dd>${money(t.fees)}</dd>` : ''}
        ${t.amount != null ? `<dt>Amount</dt><dd>${money(t.amount)}</dd>` : ''}
        ${t.ratio != null ? `<dt>Ratio</dt><dd>${t.ratio}</dd>` : ''}
        ${t.cbPct != null ? `<dt>Cost base %</dt><dd>${t.cbPct}%</dd>` : ''}
        ${t.targetPositionId ? `<dt>Target position</dt><dd>${App.posLink(t.targetPositionId)}</dd>` : ''}
        ${T.cat === 'Acquisition' ? `<dt>CGT date</dt><dd>${date(t.cgtDate || t.tradeDate)}</dd>` : ''}
        ${T.disposal ? `<dt>Lot method</dt><dd>${esc(E.ALLOC_METHODS[t.allocMethod || 'FIFO'])}</dd>` : ''}
        <dt>Reference</dt><dd>${esc(t.reference) || '—'}</dd><dt>Comments</dt><dd>${esc(t.comments) || '—'}</dd>
        <dt>Created</dt><dd>${esc(t.createdBy || '—')} · ${date(t.createdAt)}</dd>${t.updatedBy ? `<dt>Last updated</dt><dd>${esc(t.updatedBy)} · ${date(t.updatedAt)}</dd>` : ''}
      </dl></div></div>
      <div class="panel"><div class="hd">Effect on position</div><div class="bd"><dl class="kv">
        <dt>Units after</dt><dd>${led ? units(led.unitsAfter) : '—'} ${led && led.unitsDelta ? `<span class="muted">(${led.unitsDelta > 0 ? '+' : ''}${units(led.unitsDelta)})</span>` : ''}</dd>
        <dt>Cost base after</dt><dd>${led ? money(led.costBaseAfter) : '—'} ${led && led.costBaseDelta ? `<span class="muted">(Δ ${money(led.costBaseDelta)})</span>` : ''}</dd>
        <dt>Realised gain / (loss)</dt><dd>${money(lines.reduce((a, l) => a + l.gain, 0))}</dd></dl></div></div>
    </div>
    ${lines.length ? `<div class="panel"><div class="hd">CGT lines generated</div><div id="lt"></div></div>` : ''}`;
    if (lines.length) table(main.querySelector('#lt'), { search: false, rows: lines, columns: cgtLineColumns(false) });
    const del = main.querySelector('#del');
    if (del) del.onclick = async () => {
      const ok = await UI.ask(`Delete transaction ${t.id}?`, `${esc(T.label)} on ${date(t.tradeDate)} will be permanently removed. The deletion is recorded in the audit trail.`, { ok: 'Delete', danger: true, reason: 'Reason for deletion' });
      if (!ok) return;
      S.transactions = S.transactions.filter((x) => x.id !== t.id);
      App.audit('DELETE', 'Transaction', t.id, `${T.label} on ${t.tradeDate} deleted — reason: ${ok.reason}`, { fundId: t.fundId, before: t, after: null });
      App.save(); toast('Transaction deleted'); location.hash = '#/transactions?fund=' + t.fundId;
    };
  });

  function cgtLineColumns(withPos) {
    const c = [
      { key: 'date', label: 'Date', fmt: (l) => date(l.date) },
      { key: 'txId', label: 'Txn', fmt: (l) => `<a class="mono" href="#/transactions/${l.txId}">${l.txId}</a>` },
      { key: 'cgtEvent', label: 'Event', fmt: (l) => badge(l.cgtEvent) },
    ];
    if (withPos) c.push({ label: 'Position', sort: (l) => (App.pos(l.positionId) || {}).name, text: (l) => (App.pos(l.positionId) || {}).name, fmt: (l) => App.posLink(l.positionId) });
    return c.concat([
      { key: 'lotId', label: 'Parcel', fmt: (l) => `<span class="mono">${esc(l.lotId)}</span>` },
      { key: 'cgtDate', label: 'CGT date', fmt: (l) => date(l.cgtDate) },
      { key: 'component', label: 'Segment', fmt: (l) => badge(l.component, l.component === 'PRE-REFORM' ? 'blue' : l.component === 'POST-REFORM' ? 'purple' : '') },
      { key: 'units', label: 'Units', r: true, fmt: (l) => l.units ? units(l.units) : '—' },
      { key: 'proceeds', label: 'Proceeds', r: true, fmt: (l) => money(l.proceeds) },
      { key: 'costBase', label: 'Cost base', r: true, fmt: (l) => money(l.costBase) },
      { key: 'indexFactor', label: 'Index', r: true, fmt: (l) => l.indexFactor ? l.indexFactor.toFixed(3) : '—' },
      { key: 'indexedCostBase', label: 'Indexed CB', r: true, fmt: (l) => l.indexedCostBase ? money(l.indexedCostBase) : '—' },
      { key: 'gain', label: 'Gain / (loss)', r: true, fmt: (l) => `<b>${money(l.gain)}</b>` },
      { key: 'category', label: 'Category', fmt: (l) => App.catBadge(l.category) },
      { key: 'note', label: 'Note', cls: 'wrap', fmt: (l) => `<span class="muted">${esc(l.note || '')}</span>` },
    ]);
  }
  App.cgtLineColumns = cgtLineColumns;

  /* ======================= DISPOSAL ======================= */
  App.route(/^\/disposal$/, (main, _, q) => {
    if (!App.can('EDIT', App.fundId(q))) return App.deny(main, 'EDIT', 'Disposals for this fund');
    const S = App.S;
    const st = { fundId: App.fundId(q), positionId: q.position || '', type: q.type || 'SALE', date: q.date || UI.today(), settleDate: '', units: '', price: '', fees: 0,
      method: 'MIN_TAX', specific: {}, reference: '', comments: '' };
    function render() {
      const pos = App.pos(st.positionId);
      const px = pos ? E.priceOn(S, pos.securityId, st.date) : null;
      main.innerHTML = pageHead({ crumbs: [['Transactions', '#/transactions'], ['Disposal']], title: 'Disposal', sub: 'Allocate parcels to a sale and generate the disposal transaction' }) + `
      <div class="panel"><div class="hd">1. Disposal details</div><div class="bd"><form class="form cols3" id="frm" onsubmit="return false">
        ${field({ name: 'fundId', label: 'Fund', type: 'select', blank: false, value: st.fundId, options: App.fundOptions() })}
        ${field({ name: 'positionId', label: 'Position', type: 'select', value: st.positionId, options: App.posOptions(st.fundId) })}
        ${field({ name: 'type', label: 'Disposal type', type: 'select', blank: false, value: st.type, options: typeOptions((k, v) => v.disposal) })}
        ${field({ name: 'date', label: 'Trade date (CGT event date)', type: 'date', value: st.date })}
        ${field({ name: 'settleDate', label: 'Settlement date', type: 'date', value: st.settleDate })}
        ${field({ name: 'reference', label: 'Reference', value: st.reference })}
        ${field({ name: 'units', label: 'Units to dispose', type: 'number', value: st.units, help: '<a href="#" id="all">dispose all</a>' })}
        ${field({ name: 'price', label: 'Price per unit', type: 'number', value: st.price, help: px ? `Last price ${money(px.price, { dp: 4 })} on ${date(px.date)} — <a href="#" id="usePx">use</a>` : 'No market price on file' })}
        ${field({ name: 'fees', label: 'Brokerage / costs of disposal', type: 'number', value: st.fees })}
      </form></div></div>
      <div id="alloc"></div>`;
      const frm = main.querySelector('#frm');
      frm.fundId.onchange = () => { st.fundId = frm.fundId.value; App.setFund(st.fundId); st.positionId = ''; st.specific = {}; render(); };
      frm.positionId.onchange = () => { st.positionId = frm.positionId.value; st.specific = {}; render(); };
      frm.date.onchange = () => { st.date = frm.date.value; render(); };
      frm.oninput = () => { Object.assign(st, { type: frm.type.value, settleDate: frm.settleDate.value, reference: frm.reference.value, units: frm.units.value, price: frm.price.value, fees: frm.fees.value }); drawAlloc(); };
      const all = main.querySelector('#all');
      if (all) all.onclick = (e) => { e.preventDefault(); if (!pos) return; const pv = E.previewDisposal(S, { fundId: st.fundId, positionId: st.positionId, date: st.date, units: 0 }); st.units = pv.held; frm.units.value = pv.held; drawAlloc(); };
      const usePx = main.querySelector('#usePx');
      if (usePx) usePx.onclick = (e) => { e.preventDefault(); st.price = px.price; frm.price.value = px.price; drawAlloc(); };
      drawAlloc();
    }

    function drawAlloc() {
      const box = main.querySelector('#alloc');
      if (!st.positionId) { box.innerHTML = '<div class="panel"><div class="empty">Select a position to see available parcels.</div></div>'; return; }
      const pv = E.previewDisposal(S, { fundId: st.fundId, positionId: st.positionId, date: st.date, units: Number(st.units || 0), price: Number(st.price || 0), fees: Number(st.fees || 0), type: st.type, method: st.method, specific: st.specific });
      const ch = pv.chosen;
      const allocMap = Object.fromEntries(ch.allocations.map((a) => [a.lotId, a.units]));
      const rowMap = Object.fromEntries(ch.rows.map((r) => [r.lot.id, r]));
      const best = pv.comparison.slice().sort((a, b) => a.totalTaxable - b.totalTaxable)[0];
      const locked = Store.isLocked(S, st.fundId, st.date);
      const errs = [];
      if (!(Number(st.units) > 0)) errs.push('Enter units to dispose.');
      if (Number(st.units) > pv.held + 1e-9) errs.push(`Only ${units(pv.held)} units held at ${date(st.date)}.`);
      if (st.type !== 'WRITE_OFF' && !(Number(st.price) > 0)) errs.push('Enter a price per unit.');
      if (ch.shortfall > 1e-9 && Number(st.units) <= pv.held) errs.push(`Allocated units are ${units(Number(st.units) - ch.shortfall)} of ${units(st.units)} — allocate the remaining ${units(ch.shortfall)}.`);
      if (locked) errs.push('Financial year is confirmed — reopen it before posting.');

      box.innerHTML = `
      <div class="panel"><div class="hd">2. Parcel allocation method</div><div class="bd">
        <div class="seg" id="meth">${Object.entries(E.ALLOC_METHODS).map(([k, l]) => `<button type="button" data-m="${k}" class="${st.method === k ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
        <p class="muted" style="margin:10px 0 0">${st.method === 'MIN_TAX' ? 'Most tax-effective ranks parcels by estimated taxable gain per unit: losses first, then discount-eligible gains (after discount), then indexed / non-discount gains.'
          : st.method === 'SPECIFIC' ? 'Enter the units to take from each parcel below.' : ''}
          Discount rate for this fund: <b>${UI.pct(pv.rate)}</b>${pv.inScope ? ` · CGT reform applies from ${date(S.settings.reformDate)}` : ''}</p>
      </div></div>
      <div class="grid2" style="grid-template-columns: 2fr 1fr">
        <div class="panel"><div class="hd">3. Parcels held at ${date(st.date)} — ${units(pv.held)} units</div><div id="lots"></div></div>
        <div class="panel"><div class="hd">Method comparison</div><div class="bd flush"><table class="dt"><thead><tr><th>Method</th><th class="r">Gain / (loss)</th><th class="r">Est. taxable</th></tr></thead><tbody>
          ${pv.comparison.map((c) => `<tr${c.method === st.method ? ' style="background:#eef4ff"' : ''}><td>${esc(c.method)} ${c === best && Number(st.units) > 0 ? badge('lowest tax', 'green') : ''}</td><td class="r">${money(c.totalGain)}</td><td class="r">${money(c.totalTaxable)}</td></tr>`).join('')}
        </tbody></table><p class="muted" style="padding:0 12px">Est. taxable = gain after applying the fund's CGT discount to discount-eligible portions; losses shown negative. Excludes carried-forward losses.</p></div></div>
      </div>
      <div class="panel"><div class="hd">4. Review &amp; generate</div><div class="bd">
        <div class="kpis">
          <div class="kpi"><div class="l">Net proceeds</div><div class="v">${money(ch.proceeds)}</div></div>
          <div class="kpi"><div class="l">Cost base disposed</div><div class="v">${money(ch.rows.reduce((a, r) => a + r.comps.reduce((s, c) => s + (c.component === 'PRE-REFORM' ? 0 : c.costBase), 0), 0))}</div></div>
          <div class="kpi hl"><div class="l">Capital gain / (loss)</div><div class="v">${money(ch.totalGain)}</div></div>
          <div class="kpi"><div class="l">Est. taxable</div><div class="v">${money(ch.totalTaxable)}</div></div>
        </div>
        ${pv.warnings.length ? `<div class="alert warn"><ul>${pv.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
        ${errs.length ? `<div class="alert err"><ul>${errs.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
        <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn primary" id="gen" ${errs.length ? 'disabled' : ''}>Generate ${esc(TT[st.type].label)} transaction</button></div>
      </div></div>`;
      box.querySelectorAll('#meth button').forEach((b) => b.onclick = () => {
        if (b.dataset.m === 'SPECIFIC' && st.method !== 'SPECIFIC') st.specific = Object.assign({}, allocMap);
        st.method = b.dataset.m; drawAlloc();
      });
      table(box.querySelector('#lots'), {
        search: false, rows: pv.lots, empty: 'No parcels held at this date.',
        rowClass: (l) => allocMap[l.id] ? '' : 'sub',
        columns: [
          { key: 'id', label: 'Parcel', fmt: (l) => `<span class="mono">${esc(l.id)}</span>` },
          { key: 'cgtDate', label: 'CGT date', fmt: (l) => date(l.cgtDate) },
          { label: '>12m', nosort: true, fmt: (l) => E.heldOver12m(l.cgtDate, st.date) ? badge('Yes', 'green') : badge('No', 'amber') },
          { key: 'units', label: 'Units held', r: true, fmt: (l) => units(l.units) },
          { label: 'Cost / unit', r: true, nosort: true, fmt: (l) => money(l.costBase / l.units, { dp: 4 }) + (l.reset ? `<br><span class="muted">MV reset</span>` : '') },
          { label: 'Tax / unit', r: true, nosort: true, fmt: (l) => money(pv.scores[l.id], { dp: 4 }) },
          { label: 'Allocate', r: true, nosort: true, fmt: (l) => st.method === 'SPECIFIC' ? `<input type="number" class="num" style="width:110px" data-lot="${esc(l.id)}" min="0" max="${l.units}" step="any" value="${st.specific[l.id] || ''}">` : (allocMap[l.id] ? `<b>${units(allocMap[l.id])}</b>` : '—') },
          { label: 'Gain / (loss)', r: true, nosort: true, fmt: (l) => rowMap[l.id] ? money(rowMap[l.id].gain) : '' },
          { label: 'Category', nosort: true, fmt: (l) => rowMap[l.id] ? rowMap[l.id].comps.map((c) => App.catBadge(c.category)).join(' ') : '' },
        ],
        after: (el) => el.querySelectorAll('input[data-lot]').forEach((i) => i.onchange = () => { st.specific[i.dataset.lot] = Number(i.value || 0); drawAlloc(); }),
      });
      const gen = box.querySelector('#gen');
      gen.onclick = () => {
        const tx = {
          id: Store.nextId(S, 'TXN', 6), fundId: st.fundId, positionId: st.positionId, type: st.type, tradeDate: st.date, settleDate: st.settleDate || st.date,
          units: Number(st.units), price: st.type === 'WRITE_OFF' ? 0 : Number(st.price), fees: Number(st.fees || 0), amount: null,
          allocMethod: st.method, allocations: ch.allocations.map((a) => ({ lotId: a.lotId, units: a.units })),
          reference: st.reference, comments: `Generated by disposal wizard (${st.method})`, status: 'Posted', createdAt: new Date().toISOString(), createdBy: App.user().username,
        };
        tx.seq = S.counters.TXN;
        if (!App.can('EDIT', tx.fundId)) return App.deny(main, 'EDIT', 'Disposals in this fund');
        S.transactions.push(tx);
        App.audit('CREATE', 'Transaction', tx.id, `${TT[tx.type].label} ${tx.units} units @ ${tx.price} — ${(App.pos(tx.positionId) || {}).name} via disposal wizard (${tx.allocMethod}); gain/(loss) ${ch.totalGain.toFixed(2)}`, { fundId: tx.fundId, after: tx });
        App.save();
        toast(`Disposal ${tx.id} posted — gain/(loss) ${ch.totalGain.toFixed(2)}`);
        location.hash = `#/transactions/${tx.id}`;
      };
    }
    render();
  });
})();
