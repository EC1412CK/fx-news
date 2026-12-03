/* Trust Tax — master data pages: Funds, Securities, Positions */
(function () {
  'use strict';
  const { esc, money, units, date, badge, pageHead, table, field, readForm, toast } = UI;
  const E = Engine;

  const statusBadge = (s) => badge(s, s === 'Active' || s === 'Open' ? 'green' : s === 'Confirmed' ? 'blue' : s === 'Pending Approval' ? 'amber' : s === 'Disabled' ? 'red' : '');
  const regimeBadge = (f) => E.reformApplies(f) ? badge('CGT reform applies', 'purple') : badge('Reform excluded', '');
  const MONTH_OPTS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, i) => [i + 1, m]);

  function uniqueCheck(list, key, val, selfId, label) {
    if (!val) return null;
    const hit = list.find((x) => x[key] === val && x.id !== selfId);
    return hit ? `${label} "${val}" is already used by ${hit.id}` : null;
  }

  /* ======================= FUNDS ======================= */
  App.route(/^\/funds$/, (main) => {
    const S = App.S;
    main.innerHTML = pageHead({ crumbs: [['Master Data'], ['Funds']], title: 'Funds', sub: 'Trusts and funds subject to CGT calculation',
      actions: App.can('EDIT') ? `<a class="btn primary" href="#/funds/new">+ New Fund</a>` : '' }) + `<div class="panel" id="t"></div>`;
    table(main.querySelector('#t'), {
      rows: App.funds(),
      href: (f) => `/funds/${f.id}`,
      columns: [
        { key: 'id', label: 'Fund ID', fmt: (f) => `<span class="mono">${esc(f.id)}</span>` },
        { key: 'code', label: 'Code', fmt: (f) => `<b>${esc(f.code)}</b>` },
        { key: 'name', label: 'Fund Name' },
        { key: 'vpmId', label: 'VPM ID' },
        { key: 'investranId', label: 'Investran ID' },
        { key: 'aladdinTicker', label: 'Aladdin Ticker' },
        { key: 'entityType', label: 'Entity Type', text: (f) => (E.ENTITY_TYPES[f.entityType] || {}).label, fmt: (f) => esc((E.ENTITY_TYPES[f.entityType] || {}).label) },
        { label: 'Tax Regime', nosort: true, fmt: regimeBadge, text: (f) => E.reformApplies(f) ? 'reform' : 'excluded' },
        { label: 'Current FY', sort: (f) => App.currentFy(f), fmt: (f) => E.fyLabel(f, App.currentFy(f)) },
        { key: 'status', label: 'Status', fmt: (f) => statusBadge(f.status) },
      ],
    });
  });

  function fundForm(main, f) {
    const S = App.S;
    const isNew = !f;
    f = f || { id: Store.nextId(JSON.parse(JSON.stringify(S)), 'FND'), entityType: 'UNIT_TRUST', fyEndMonth: 6, baseCcy: 'AUD', status: 'Active', openingCfLoss: 0,
      inceptionDate: UI.today(), firstFy: null, reformApplies: '' };
    const reformVal = f.reformApplies === true ? 'Y' : f.reformApplies === false ? 'N' : '';
    main.innerHTML = pageHead({ crumbs: [['Master Data'], ['Funds', '#/funds'], [isNew ? 'New' : f.code]], title: isNew ? 'Create New Fund' : `Edit Fund — ${f.name}` }) + `
    <form class="panel" id="frm"><div class="bd"><div class="form cols3">
      <div class="form-section">Identification</div>
      ${field({ name: 'id', label: 'Fund ID', value: f.id, readonly: true, help: 'System generated' })}
      ${field({ name: 'code', label: 'Fund Code', value: f.code, required: true, placeholder: 'e.g. SCGT' })}
      ${field({ name: 'name', label: 'Fund Name', value: f.name, required: true })}
      ${field({ name: 'vpmId', label: 'VPM ID', value: f.vpmId, required: true })}
      ${field({ name: 'investranId', label: 'Investran ID', value: f.investranId, required: true })}
      ${field({ name: 'aladdinTicker', label: 'Aladdin Ticker', value: f.aladdinTicker, required: true })}
      <div class="form-section">Tax profile</div>
      ${field({ name: 'entityType', label: 'Entity Type', type: 'select', blank: false, value: f.entityType, options: Object.entries(E.ENTITY_TYPES).map(([k, v]) => [k, v.label]) })}
      ${field({ name: 'reformApplies', label: '2027 CGT reform applies', type: 'select', blank: false, value: reformVal, options: [['', 'Default for entity type'], ['Y', 'Yes — override'], ['N', 'No — override']],
        help: 'Reform (indexation + market value reset) applies to most trusts; MIT/AMIT & super excluded.' })}
      ${field({ name: 'openingCfLoss', label: 'Opening carried-forward capital loss', type: 'number', value: f.openingCfLoss, help: 'Net capital losses brought in before first FY in system' })}
      <div class="form-section">Financial year</div>
      ${field({ name: 'fyEndMonth', label: 'Financial Year End Month', type: 'select', blank: false, value: f.fyEndMonth, options: MONTH_OPTS, readonly: !isNew })}
      ${field({ name: 'inceptionDate', label: 'Inception Date', type: 'date', value: f.inceptionDate, required: true })}
      ${field({ name: 'firstFy', label: 'First Financial Year (ending)', type: 'number', value: f.firstFy, step: 1, help: 'Year the first FY ends, e.g. 2024 = FY2023-24. Defaults from inception date.', readonly: !isNew })}
      ${field({ name: 'baseCcy', label: 'Base Currency', type: 'select', blank: false, value: f.baseCcy, options: [['AUD', 'AUD'], ['USD', 'USD'], ['NZD', 'NZD']] })}
      ${field({ name: 'status', label: 'Status', type: 'select', blank: false, value: f.status, options: [['Active', 'Active'], ['Inactive', 'Inactive'], ['Terminated', 'Terminated']] })}
    </div></div>
    <div class="form-actions"><a class="btn" href="${isNew ? '#/funds' : '#/funds/' + f.id}">Cancel</a><button class="btn primary">${isNew ? 'Create Fund' : 'Save Changes'}</button></div></form>`;

    main.querySelector('#frm').onsubmit = (e) => {
      e.preventDefault();
      const v = readForm(e.target);
      const errs = [uniqueCheck(S.funds, 'code', v.code, f.id, 'Fund code'), uniqueCheck(S.funds, 'vpmId', v.vpmId, f.id, 'VPM ID'),
        uniqueCheck(S.funds, 'investranId', v.investranId, f.id, 'Investran ID'), uniqueCheck(S.funds, 'aladdinTicker', v.aladdinTicker, f.id, 'Aladdin ticker')].filter(Boolean);
      if (errs.length) return toast(errs[0], true);
      v.reformApplies = v.reformApplies === 'Y' ? true : v.reformApplies === 'N' ? false : '';
      v.fyEndMonth = Number(v.fyEndMonth);
      v.openingCfLoss = Number(v.openingCfLoss || 0);
      if (!isNew && !App.can('EDIT', f.id)) return App.deny(main, 'EDIT', 'Editing this fund');
      const before = isNew ? null : JSON.parse(JSON.stringify(f));
      if (isNew) {
        v.id = Store.nextId(S, 'FND');
        v.firstFy = v.firstFy || E.fyOf(v, v.inceptionDate);
        S.funds.push(v);
        const cur = Math.max(v.firstFy, E.fyOf(v, UI.today()));
        for (let fy = v.firstFy; fy <= cur; fy++) Store.addFinancialYear(S, v, fy);
        App.setFund(v.id);
      } else {
        delete v.fyEndMonth; delete v.firstFy;
        Object.assign(f, v);
      }
      const after = isNew ? v : f;
      App.audit(isNew ? 'CREATE' : 'UPDATE', 'Fund', after.id, `Fund ${after.code} — ${after.name} ${isNew ? 'created' : 'updated'}`, { fundId: after.id, before, after });
      App.save();
      toast(isNew ? `Fund ${v.code} created` : 'Fund saved');
      location.hash = `#/funds/${isNew ? v.id : f.id}`;
    };
  }
  App.route(/^\/funds\/new$/, (main) => fundForm(main, null), 'EDIT');
  App.route(/^\/funds\/([^/]+)\/edit$/, (main, [id]) => App.can('EDIT', id) ? fundForm(main, App.fund(id)) : App.deny(main, 'EDIT', 'Editing this fund'), 'EDIT');

  App.route(/^\/funds\/([^/]+)$/, (main, [id]) => {
    const S = App.S, f = App.fund(id);
    if (!f) { main.innerHTML = '<div class="empty">Fund not found</div>'; return; }
    if (!App.canSeeFund(f.id)) return App.deny(main, 'VIEW', 'This fund');
    App.setFund(f.id);
    const ed = App.can('EDIT', f.id);
    const fys = S.financialYears.filter((x) => x.fundId === f.id).sort((a, b) => b.fy - a.fy);
    const h = E.holdings(S, f.id, UI.today());
    const totMv = h.rows.reduce((s, r) => s + (r.mv || 0), 0), totCb = h.rows.reduce((s, r) => s + r.costBase, 0);
    const cf = E.openingCarryForward(S, f, App.currentFy(f));
    main.innerHTML = pageHead({ crumbs: [['Master Data'], ['Funds', '#/funds'], [f.code]], title: f.name, sub: `${esc(f.id)} · ${regimeBadge(f)} ${statusBadge(f.status)}`,
      actions: App.historyLink('Fund', f.id) + (ed ? `<a class="btn" href="#/transactions/new?fund=${f.id}">+ Transaction</a><a class="btn" href="#/positions/new?fund=${f.id}">+ Position</a><a class="btn primary" href="#/funds/${f.id}/edit">Edit</a>` : '') }) + `
    <div class="kpis">
      <div class="kpi"><div class="l">Positions held</div><div class="v">${h.rows.length}</div><div class="s">as at today</div></div>
      <div class="kpi"><div class="l">Cost base</div><div class="v">${money(totCb, { dp: 0 })}</div></div>
      <div class="kpi"><div class="l">Market value</div><div class="v">${money(totMv, { dp: 0 })}</div><div class="s">Unrealised ${money(totMv - totCb, { dp: 0 })}</div></div>
      <div class="kpi"><div class="l">Carried-forward loss</div><div class="v">${money(cf.amount, { dp: 0 })}</div><div class="s">${esc(cf.source)}</div></div>
    </div>
    <div class="grid2">
      <div class="panel"><div class="hd">Fund details</div><div class="bd"><dl class="kv">
        <dt>Fund ID</dt><dd class="mono">${esc(f.id)}</dd><dt>Fund Code</dt><dd>${esc(f.code)}</dd>
        <dt>VPM ID</dt><dd>${esc(f.vpmId)}</dd><dt>Investran ID</dt><dd>${esc(f.investranId)}</dd><dt>Aladdin Ticker</dt><dd>${esc(f.aladdinTicker)}</dd>
        <dt>Entity Type</dt><dd>${esc((E.ENTITY_TYPES[f.entityType] || {}).label)}</dd>
        <dt>CGT discount rate</dt><dd>${UI.pct(E.discountRate(S, f), 2)} ${E.reformApplies(f) ? `<span class="muted">(until ${date(S.settings.reformDate)} — indexation thereafter)</span>` : ''}</dd>
        <dt>FY end</dt><dd>${MONTH_OPTS[f.fyEndMonth - 1][1]}</dd><dt>Inception</dt><dd>${date(f.inceptionDate)}</dd>
        <dt>Base currency</dt><dd>${esc(f.baseCcy)}</dd><dt>Opening CF loss</dt><dd>${money(f.openingCfLoss)}</dd>
      </dl></div></div>
      <div class="panel"><div class="hd">Financial years<div class="right">${ed ? '<button class="btn sm" id="addFy">+ Add next FY</button>' : ''}</div></div><div class="bd flush" id="fyT"></div></div>
    </div>
    <div class="panel"><div class="hd">Positions<div class="right"><a href="#/holdings?fund=${f.id}">View holdings →</a></div></div><div id="posT"></div></div>`;

    table(main.querySelector('#fyT'), {
      search: false, rows: fys,
      columns: [
        { key: 'label', label: 'Financial Year', fmt: (x) => `<a href="#/cgt?fund=${f.id}&fy=${x.fy}">${esc(x.label)}</a>` },
        { key: 'startDate', label: 'Start', fmt: (x) => date(x.startDate) }, { key: 'endDate', label: 'End', fmt: (x) => date(x.endDate) },
        { key: 'status', label: 'Status', fmt: (x) => statusBadge(x.status) },
        { label: 'Net capital gain', r: true, nosort: true, fmt: (x) => { const r = S.taxResults.find((t) => t.fundId === f.id && t.fy === x.fy && t.status === 'Confirmed'); return r ? money(r.netCapitalGain) : '<span class="muted">—</span>'; } },
      ],
    });
    if (ed) main.querySelector('#addFy').onclick = () => {
      const max = Math.max(f.firstFy - 1, ...fys.map((x) => x.fy));
      const row = Store.addFinancialYear(S, f, max + 1);
      App.audit('CREATE', 'FinancialYear', row.id, `${row.label} added to ${f.code}`, { fundId: f.id, after: row }); App.save(); toast(`${E.fyLabel(f, max + 1)} added`); App.render();
    };
    const posRows = S.positions.filter((p) => p.fundId === f.id).map((p) => Object.assign({}, p, { h: h.rows.find((r) => r.positionId === p.id) }));
    table(main.querySelector('#posT'), {
      rows: posRows, href: (p) => `/positions/${p.id}`,
      columns: [
        { key: 'id', label: 'Position ID', fmt: (p) => `<span class="mono">${p.id}</span>` }, { key: 'name', label: 'Name' },
        { label: 'Security', sort: (p) => App.secLabel(p.securityId), fmt: (p) => esc(App.secLabel(p.securityId)) },
        { label: 'Units', r: true, sort: (p) => p.h ? p.h.units : 0, fmt: (p) => units(p.h ? p.h.units : 0) },
        { label: 'Cost base', r: true, sort: (p) => p.h ? p.h.costBase : 0, fmt: (p) => money(p.h ? p.h.costBase : 0) },
        { label: 'Market value', r: true, sort: (p) => p.h ? p.h.mv : 0, fmt: (p) => money(p.h ? p.h.mv : 0) },
      ],
    });
  });

  /* ======================= SECURITIES ======================= */
  App.route(/^\/securities$/, (main) => {
    const S = App.S;
    main.innerHTML = pageHead({ crumbs: [['Master Data'], ['Securities']], title: 'Securities', sub: 'Security master',
      actions: App.can('EDIT') ? `<a class="btn primary" href="#/securities/new">+ New Security</a>` : '' }) + `<div class="panel" id="t"></div>`;
    table(main.querySelector('#t'), {
      rows: S.securities, href: (s) => `/securities/${s.id}`,
      columns: [
        { key: 'id', label: 'Security ID', fmt: (s) => `<span class="mono">${s.id}</span>` },
        { key: 'ticker', label: 'Ticker', fmt: (s) => `<b>${esc(s.ticker)}</b>` },
        { key: 'name', label: 'Security Name' },
        { key: 'vpmId', label: 'VPM ID' }, { key: 'investranId', label: 'Investran ID' },
        { key: 'bcusip', label: 'Aladdin BCUSIP', fmt: (s) => `<span class="mono">${esc(s.bcusip)}</span>` },
        { key: 'isin', label: 'ISIN' }, { key: 'secType', label: 'Type', fmt: (s) => esc(s.secType) + (s.isAmit ? ' ' + badge('AMIT', 'purple') : '') },
        { label: 'Last price', r: true, nosort: true, fmt: (s) => { const p = E.priceOn(S, s.id, UI.today()); return p ? `${money(p.price, { dp: 4 })} <span class="muted">${date(p.date)}</span>` : '—'; } },
        { key: 'status', label: 'Status', fmt: (s) => statusBadge(s.status) },
      ],
    });
  });

  function secForm(main, s) {
    const S = App.S, isNew = !s;
    s = s || { currency: 'AUD', exchange: 'ASX', status: 'Active', assetClass: 'Equity', secType: 'Ordinary Share', isAmit: false };
    main.innerHTML = pageHead({ crumbs: [['Master Data'], ['Securities', '#/securities'], [isNew ? 'New' : s.ticker]], title: isNew ? 'Create Security' : `Edit Security — ${s.name}` }) + `
    <form class="panel" id="frm"><div class="bd"><div class="form cols3">
      <div class="form-section">Identification</div>
      ${field({ name: 'id', label: 'Security ID', value: s.id || '(auto)', readonly: true })}
      ${field({ name: 'name', label: 'Security Name', value: s.name, required: true })}
      ${field({ name: 'ticker', label: 'Ticker', value: s.ticker, required: true })}
      ${field({ name: 'vpmId', label: 'VPM ID', value: s.vpmId, required: true })}
      ${field({ name: 'investranId', label: 'Investran ID', value: s.investranId, required: true })}
      ${field({ name: 'bcusip', label: 'Aladdin BCUSIP', value: s.bcusip, required: true, help: '9-character BlackRock CUSIP' })}
      ${field({ name: 'isin', label: 'ISIN', value: s.isin })}
      <div class="form-section">Classification</div>
      ${field({ name: 'assetClass', label: 'Asset Class', type: 'select', blank: false, value: s.assetClass, options: ['Equity', 'Fund', 'Fixed Income', 'Private Equity', 'Property', 'Other'].map((x) => [x, x]) })}
      ${field({ name: 'secType', label: 'Security Type', type: 'select', blank: false, value: s.secType, options: ['Ordinary Share', 'ETF Unit', 'Unit Trust', 'Stapled Security', 'Bond', 'PE Fund Interest', 'Option / Right'].map((x) => [x, x]) })}
      ${field({ name: 'currency', label: 'Currency', type: 'select', blank: false, value: s.currency, options: ['AUD', 'USD', 'NZD', 'EUR', 'GBP'].map((x) => [x, x]) })}
      ${field({ name: 'exchange', label: 'Exchange', value: s.exchange })}
      ${field({ name: 'status', label: 'Status', type: 'select', blank: false, value: s.status, options: [['Active', 'Active'], ['Delisted', 'Delisted'], ['Inactive', 'Inactive']] })}
      ${field({ name: 'isAmit', label: 'Issuer is an AMIT (AMMA statements / cost base net amounts)', type: 'checkbox', value: s.isAmit, span: 'full' })}
    </div></div>
    <div class="form-actions"><a class="btn" href="#/securities">Cancel</a><button class="btn primary">${isNew ? 'Create Security' : 'Save Changes'}</button></div></form>`;
    main.querySelector('#frm').onsubmit = (e) => {
      e.preventDefault();
      const v = readForm(e.target);
      const err = [uniqueCheck(S.securities, 'bcusip', v.bcusip, s.id, 'BCUSIP'), uniqueCheck(S.securities, 'vpmId', v.vpmId, s.id, 'VPM ID'), uniqueCheck(S.securities, 'investranId', v.investranId, s.id, 'Investran ID')].filter(Boolean)[0];
      if (err) return toast(err, true);
      const before = isNew ? null : JSON.parse(JSON.stringify(s));
      if (isNew) { v.id = Store.nextId(S, 'SEC'); S.securities.push(v); } else { delete v.id; Object.assign(s, v); }
      const after = isNew ? v : s;
      App.audit(isNew ? 'CREATE' : 'UPDATE', 'Security', after.id, `Security ${after.ticker} — ${after.name} ${isNew ? 'created' : 'updated'}`, { before, after });
      App.save(); toast('Security saved'); location.hash = `#/securities/${isNew ? v.id : s.id}`;
    };
  }
  App.route(/^\/securities\/new$/, (main) => secForm(main, null), 'EDIT');
  App.route(/^\/securities\/([^/]+)\/edit$/, (main, [id]) => secForm(main, App.sec(id)), 'EDIT');
  App.route(/^\/securities\/([^/]+)$/, (main, [id]) => {
    const S = App.S, s = App.sec(id);
    if (!s) { main.innerHTML = '<div class="empty">Security not found</div>'; return; }
    const prices = S.prices.filter((p) => p.securityId === s.id).sort((a, b) => b.date.localeCompare(a.date));
    main.innerHTML = pageHead({ crumbs: [['Master Data'], ['Securities', '#/securities'], [s.ticker]], title: `${s.ticker} — ${s.name}`, sub: `${esc(s.id)} ${statusBadge(s.status)}`,
      actions: App.historyLink('Security', s.id) + (App.can('EDIT') ? `<a class="btn" href="#/prices?security=${s.id}">+ Price</a><a class="btn primary" href="#/securities/${s.id}/edit">Edit</a>` : '') }) + `
    <div class="grid2">
      <div class="panel"><div class="hd">Security details</div><div class="bd"><dl class="kv">
        <dt>Security ID</dt><dd class="mono">${esc(s.id)}</dd><dt>VPM ID</dt><dd>${esc(s.vpmId)}</dd><dt>Investran ID</dt><dd>${esc(s.investranId)}</dd>
        <dt>Aladdin BCUSIP</dt><dd class="mono">${esc(s.bcusip)}</dd><dt>ISIN</dt><dd>${esc(s.isin)}</dd><dt>Asset class</dt><dd>${esc(s.assetClass)}</dd>
        <dt>Type</dt><dd>${esc(s.secType)} ${s.isAmit ? badge('AMIT', 'purple') : ''}</dd><dt>Currency / Exchange</dt><dd>${esc(s.currency)} / ${esc(s.exchange)}</dd>
      </dl></div></div>
      <div class="panel"><div class="hd">Price history</div><div id="pt"></div></div>
    </div>
    <div class="panel"><div class="hd">Positions in this security</div><div id="post"></div></div>`;
    table(main.querySelector('#pt'), { search: false, rows: prices.slice(0, 12), columns: [{ key: 'date', label: 'Date', fmt: (p) => date(p.date) }, { key: 'price', label: 'Price', r: true, fmt: (p) => money(p.price, { dp: 4 }) }, { key: 'source', label: 'Source' }] });
    table(main.querySelector('#post'), { search: false, rows: S.positions.filter((p) => p.securityId === s.id && App.canSeeFund(p.fundId)), href: (p) => `/positions/${p.id}`,
      columns: [{ key: 'id', label: 'Position ID' }, { key: 'name', label: 'Name' }, { label: 'Fund', sort: (p) => p.fundId, fmt: (p) => App.fundLink(p.fundId) }, { key: 'status', label: 'Status', fmt: (p) => statusBadge(p.status) }] });
  });

  /* ======================= POSITIONS ======================= */
  App.route(/^\/positions$/, (main, _, q) => {
    const S = App.S, fid = App.fundId(q);
    const draw = (fundId) => {
      const h = E.holdings(S, fundId, UI.today());
      const rows = S.positions.filter((p) => p.fundId === fundId).map((p) => Object.assign({}, p, { h: h.rows.find((r) => r.positionId === p.id) }));
      main.innerHTML = pageHead({ crumbs: [['Master Data'], ['Positions']], title: 'Positions', sub: 'A position is a fund × security holding; units and parcels (each with its own CGT date) are built from transactions.',
        actions: App.can('EDIT', fundId) ? `<a class="btn primary" href="#/positions/new?fund=${fundId}">+ New Position</a>` : '' }) + `<div class="panel">${App.fundBar(fundId)}<div id="t"></div></div>`;
      App.bindFundBar(main, draw);
      table(main.querySelector('#t'), {
        rows, href: (p) => `/positions/${p.id}`,
        columns: [
          { key: 'id', label: 'Position ID', fmt: (p) => `<span class="mono">${p.id}</span>` },
          { key: 'name', label: 'Position Name', fmt: (p) => `<b>${esc(p.name)}</b>` },
          { key: 'vpmId', label: 'VPM ID' }, { key: 'investranId', label: 'Investran ID' },
          { label: 'Security', sort: (p) => App.secLabel(p.securityId), fmt: (p) => esc(App.secLabel(p.securityId)) },
          { key: 'openDate', label: 'Opened', fmt: (p) => date(p.openDate) },
          { label: 'Parcels', r: true, sort: (p) => p.h ? p.h.lots : 0, fmt: (p) => p.h ? p.h.lots : 0 },
          { label: 'Units', r: true, sort: (p) => p.h ? p.h.units : 0, fmt: (p) => units(p.h ? p.h.units : 0) },
          { label: 'Cost base', r: true, sort: (p) => p.h ? p.h.costBase : 0, fmt: (p) => money(p.h ? p.h.costBase : 0) },
          { key: 'status', label: 'Status', fmt: (p) => statusBadge(p.status) },
        ],
      });
    };
    draw(fid);
  });

  function posForm(main, p, q) {
    const S = App.S, isNew = !p;
    p = p || { fundId: App.fundId(q), securityId: q.security || '', openDate: UI.today(), status: 'Open' };
    main.innerHTML = pageHead({ crumbs: [['Master Data'], ['Positions', '#/positions'], [isNew ? 'New' : p.name]], title: isNew ? 'Create Position' : `Edit Position — ${p.name}` }) + `
    <form class="panel" id="frm"><div class="bd"><div class="form cols3">
      ${field({ name: 'fundId', label: 'Fund', type: 'select', required: true, value: p.fundId, options: App.fundOptions(), readonly: !isNew })}
      ${field({ name: 'securityId', label: 'Security', type: 'select', required: true, value: p.securityId, options: App.secOptions(), readonly: !isNew })}
      ${field({ name: 'id', label: 'Position ID', value: p.id || '(auto)', readonly: true })}
      ${field({ name: 'name', label: 'Position Name', value: p.name, required: true, help: 'Defaults to FUND - TICKER' })}
      ${field({ name: 'vpmId', label: 'VPM ID', value: p.vpmId, required: true })}
      ${field({ name: 'investranId', label: 'Investran ID', value: p.investranId, required: true })}
      ${field({ name: 'openDate', label: 'Open Date', type: 'date', value: p.openDate, required: true })}
      ${field({ name: 'status', label: 'Status', type: 'select', blank: false, value: p.status, options: [['Open', 'Open'], ['Closed', 'Closed']] })}
      <div class="f full help"><b>Units &amp; CGT dates</b> are not entered here. After creating the position, post acquisition transactions (Purchase, DRP, Transfer In…) —
        each acquisition creates a parcel with its own CGT acquisition date.</div>
    </div></div>
    <div class="form-actions"><a class="btn" href="#/positions">Cancel</a>${isNew ? '<button class="btn" name="andTx" value="1">Create &amp; add purchase</button>' : ''}<button class="btn primary">${isNew ? 'Create Position' : 'Save Changes'}</button></div></form>`;
    const frm = main.querySelector('#frm');
    const autoName = () => {
      if (!isNew) return;
      const f = App.fund(frm.fundId.value), s = App.sec(frm.securityId.value);
      if (f && s) {
        if (!frm.name.dataset.touched) frm.name.value = `${f.code} - ${s.ticker}`;
        if (!frm.vpmId.dataset.touched) frm.vpmId.value = `VPM-P-${f.code}-${s.ticker}`;
        if (!frm.investranId.dataset.touched) frm.investranId.value = `INV-POS-${f.code}-${s.ticker}`;
      }
    };
    ['name', 'vpmId', 'investranId'].forEach((n) => frm[n].addEventListener('input', () => frm[n].dataset.touched = 1));
    frm.fundId.onchange = autoName; frm.securityId.onchange = autoName; autoName();
    let andTx = false;
    const btn = frm.querySelector('[name=andTx]'); if (btn) btn.onclick = () => andTx = true;
    frm.onsubmit = (e) => {
      e.preventDefault();
      const v = readForm(frm);
      if (isNew && S.positions.some((x) => x.fundId === v.fundId && x.securityId === v.securityId && x.status !== 'Closed'))
        return toast('An open position already exists for this fund and security', true);
      const err = [uniqueCheck(S.positions, 'vpmId', v.vpmId, p.id, 'VPM ID'), uniqueCheck(S.positions, 'investranId', v.investranId, p.id, 'Investran ID')].filter(Boolean)[0];
      if (err) return toast(err, true);
      delete v.andTx;
      if (!App.can('EDIT', v.fundId || p.fundId)) return App.deny(main, 'EDIT', 'Positions in this fund');
      const before = isNew ? null : JSON.parse(JSON.stringify(p));
      if (isNew) { v.id = Store.nextId(S, 'POS'); S.positions.push(v); } else { delete v.id; delete v.fundId; delete v.securityId; Object.assign(p, v); }
      const after = isNew ? v : p;
      App.audit(isNew ? 'CREATE' : 'UPDATE', 'Position', after.id, `Position ${after.name} ${isNew ? 'created' : 'updated'}`, { fundId: after.fundId, before, after });
      App.save(); toast('Position saved');
      const pid = isNew ? v.id : p.id;
      location.hash = andTx ? `#/transactions/new?fund=${v.fundId || p.fundId}&position=${pid}&type=PURCHASE` : `#/positions/${pid}`;
    };
  }
  App.route(/^\/positions\/new$/, (main, _, q) => posForm(main, null, q), 'EDIT');
  App.route(/^\/positions\/([^/]+)\/edit$/, (main, [id], q) => App.pos(id) && App.can('EDIT', App.pos(id).fundId) ? posForm(main, App.pos(id), q) : App.deny(main, 'EDIT', 'Editing this position'), 'EDIT');

  App.route(/^\/positions\/([^/]+)$/, (main, [id], q) => {
    const S = App.S, p = App.pos(id);
    if (!p) { main.innerHTML = '<div class="empty">Position not found</div>'; return; }
    if (!App.canSeeFund(p.fundId)) return App.deny(main, 'VIEW', 'This position');
    const f = App.fund(p.fundId), s = App.sec(p.securityId);
    const ed = App.can('EDIT', p.fundId);
    const asOf = q.asOf || UI.today();
    const st = E.replayFund(S, f.id, asOf);
    const lots = st.lots.filter((l) => l.positionId === p.id);
    const px = E.priceOn(S, s.id, asOf);
    const tot = { u: lots.reduce((a, l) => a + l.units, 0), cb: lots.reduce((a, l) => a + l.costBase, 0) };
    const ledger = st.ledger.filter((x) => x.positionId === p.id);
    const txMap = Object.fromEntries(S.transactions.map((t) => [t.id, t]));
    const realised = st.lines.filter((l) => l.positionId === p.id).reduce((a, l) => a + l.gain, 0);
    main.innerHTML = pageHead({ crumbs: [['Master Data'], ['Positions', '#/positions'], [p.name]], title: p.name, sub: `${esc(p.id)} · ${App.fundLink(f.id)} · ${esc(App.secLabel(s.id))} ${statusBadge(p.status)}`,
      actions: App.historyLink('Position', p.id) + (ed ? `<a class="btn" href="#/transactions/new?fund=${f.id}&position=${p.id}">+ Transaction</a><a class="btn" href="#/disposal?fund=${f.id}&position=${p.id}">Dispose</a><a class="btn primary" href="#/positions/${p.id}/edit">Edit</a>` : '') }) + `
    <div class="kpis">
      <div class="kpi"><div class="l">Units held</div><div class="v">${units(tot.u)}</div><div class="s">as at ${date(asOf)}</div></div>
      <div class="kpi"><div class="l">Cost base</div><div class="v">${money(tot.cb)}</div><div class="s">${lots.length} open parcel(s)</div></div>
      <div class="kpi"><div class="l">Market value</div><div class="v">${px ? money(tot.u * px.price) : '—'}</div><div class="s">${px ? `@ ${money(px.price, { dp: 4 })} on ${date(px.date)}` : 'no price'}</div></div>
      <div class="kpi"><div class="l">Realised gain / (loss) to date</div><div class="v">${money(realised)}</div></div>
    </div>
    <div class="panel"><div class="hd">Position identifiers</div><div class="bd"><dl class="kv">
      <dt>Position ID</dt><dd class="mono">${esc(p.id)}</dd><dt>VPM ID</dt><dd>${esc(p.vpmId)}</dd><dt>Investran ID</dt><dd>${esc(p.investranId)}</dd>
      <dt>Security BCUSIP</dt><dd class="mono">${esc(s.bcusip)}</dd><dt>Opened</dt><dd>${date(p.openDate)}</dd></dl></div></div>
    <div class="panel"><div class="hd">Open parcels (tax lots)<div class="right"><label class="muted">As at <input type="date" id="asOf" value="${asOf}"></label></div></div><div id="lt"></div></div>
    <div class="panel"><div class="hd">Transaction ledger — running balance</div><div id="led"></div></div>`;
    main.querySelector('#asOf').onchange = (e) => location.hash = `#/positions/${p.id}?asOf=${e.target.value}`;
    table(main.querySelector('#lt'), {
      search: false, rows: lots, empty: 'No open parcels',
      columns: lotColumns(asOf),
      foot: () => ['Total', '', '', units(tot.u), money(tot.cb), '', '', '', ''],
    });
    table(main.querySelector('#led'), {
      search: false, rows: ledger, empty: 'No transactions',
      columns: [
        { key: 'date', label: 'Trade date', fmt: (x) => date(x.date) },
        { key: 'txId', label: 'Txn ID', fmt: (x) => `<a class="mono" href="#/transactions/${x.txId}">${x.txId}</a>` },
        { key: 'type', label: 'Type', fmt: (x) => App.txBadge(x.type) },
        { label: 'Units', r: true, nosort: true, fmt: (x) => { const t = txMap[x.txId]; return t && t.units != null ? units(t.units) : '—'; } },
        { label: 'Price', r: true, nosort: true, fmt: (x) => { const t = txMap[x.txId]; return t && t.price != null ? money(t.price, { dp: 4 }) : '—'; } },
        { key: 'unitsDelta', label: 'Δ Units', r: true, fmt: (x) => x.unitsDelta == null ? '—' : money(x.unitsDelta, { dp: 4 }) },
        { key: 'unitsAfter', label: 'Running units', r: true, fmt: (x) => `<b>${units(x.unitsAfter)}</b>` },
        { key: 'costBaseDelta', label: 'Δ Cost base', r: true, fmt: (x) => x.costBaseDelta == null ? '—' : money(x.costBaseDelta) },
        { key: 'costBaseAfter', label: 'Running cost base', r: true, fmt: (x) => money(x.costBaseAfter) },
        { key: 'realised', label: 'Realised G/(L)', r: true, fmt: (x) => x.realised ? money(x.realised) : '—' },
      ],
    });
  });

  function lotColumns(asOf) {
    return [
      { key: 'id', label: 'Parcel ID', fmt: (l) => `<span class="mono">${esc(l.id)}</span>` },
      { key: 'cgtDate', label: 'CGT date', fmt: (l) => date(l.cgtDate) },
      { label: '> 12 months', nosort: true, fmt: (l) => E.heldOver12m(l.cgtDate, asOf) ? badge('Yes', 'green') : badge('No', 'amber') },
      { key: 'units', label: 'Units', r: true, fmt: (l) => units(l.units) },
      { key: 'costBase', label: 'Cost base', r: true, fmt: (l) => money(l.costBase) },
      { label: 'Cost / unit', r: true, sort: (l) => l.costBase / l.units, fmt: (l) => money(l.costBase / l.units, { dp: 4 }) },
      { label: 'Reform MV reset', r: true, nosort: true, fmt: (l) => l.reset ? `${money(l.reset.mv)}<br><span class="muted">orig CB ${money(l.reset.costBase)}</span>` : '<span class="muted">—</span>' },
      { key: 'indexBase', label: 'Index base date', fmt: (l) => l.indexBase ? date(l.indexBase) : '<span class="muted">n/a</span>' },
      { key: 'sourceTxId', label: 'Source txn', fmt: (l) => `<a class="mono" href="#/transactions/${l.sourceTxId}">${l.sourceTxId}</a>` },
    ];
  }
  App.lotColumns = lotColumns;
})();
