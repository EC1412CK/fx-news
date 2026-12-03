/* Trust Tax — CGT calculation, tax history, market values, holdings, tax lots, CPI, settings */
(function () {
  'use strict';
  const { esc, money, units, date, badge, pageHead, table, field, readForm, toast, qs } = UI;
  const E = Engine;

  /* ======================= CAPITAL GAIN / LOSS CALCULATION ======================= */
  App.route(/^\/cgt$/, (main, _, q) => {
    const S = App.S;
    const fundId = App.fundId(q), fund = App.fund(fundId);
    const fyOpts = App.fySelectOptions(fundId);
    const fy = Number(q.fy) || App.currentFy(fund) - 1;
    const snap = S.taxResults.find((x) => x.fundId === fundId && x.fy === fy);
    const confirmed = snap && snap.status === 'Confirmed' ? snap : null;
    const pending = snap && snap.status === 'Pending Approval' ? snap : null;
    const me = App.user();
    const sodBlocked = pending && S.settings.requireSoD && pending.submittedById === me.id;
    const r = E.computeFY(S, fundId, fy);
    const rate = r.discountRate;
    const bucketName = { NON_DISCOUNT: 'Non-discount gains (≤ 12 months / post-reform excess)', INDEXED: 'Indexed gains (post-reform, CPI)', DISCOUNT: 'Discountable gains (pre-reform, > 12 months)' };
    const drift = snap && Math.abs(snap.netCapitalGain - r.netCapitalGain) + Math.abs(snap.closingCfLoss - r.closingCfLoss) > 0.005;
    let actions = `<button class="btn" id="csv">Export lines (CSV)</button>`;
    if (confirmed) actions += `<a class="btn" href="#/tax-history?fund=${fundId}&fy=${fy}">View in Tax History</a>`;
    else if (pending) {
      if (App.can('APPROVE', fundId) && !sodBlocked) actions += `<button class="btn danger" id="reject">Reject</button><button class="btn primary" id="approve">Approve &amp; Lock</button>`;
      else if (pending.submittedById === me.id) actions += `<button class="btn" id="withdraw">Withdraw submission</button>`;
    } else if (App.can('EDIT', fundId)) {
      actions += `<button class="btn primary" id="submit">Submit ${esc(r.fyLabel)} for approval</button>`;
      if (App.can('APPROVE', fundId) && !S.settings.requireSoD) actions += `<button class="btn primary" id="direct">Approve &amp; Lock</button>`;
    }
    const stBadge = confirmed ? badge('Approved & locked', 'blue') : pending ? badge('Pending approval', 'amber') : badge('Draft', '');
    const priorOpen = S.financialYears.filter((x) => x.fundId === fundId && x.fy < fy && x.status !== 'Confirmed' && x.fy >= (fund.firstFy || 0));

    main.innerHTML = pageHead({ crumbs: [['Tax'], ['Capital Gain / Loss']], title: 'Capital Gain / Loss Calculation',
      sub: `${esc(fund.name)} · ${esc(r.fyLabel)} (${date(r.start)} – ${date(r.end)}) · ${stBadge}`, actions }) + `
    <div class="steps"><span class="${!snap ? 'on' : 'done'}">1. Calculate (draft)</span><span class="${pending ? 'on' : confirmed ? 'done' : ''}">2. Submit for approval <small>Edit</small></span><span class="${confirmed ? 'done on' : ''}">3. Approve &amp; lock <small>Approval &amp; Lock</small></span></div>
    <div class="panel">${App.fundBar(fundId, `<label>Financial year<select id="fy">${fyOpts.map((o) => `<option value="${o[0]}" ${Number(o[0]) === fy ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>
      <span class="muted" style="align-self:center">Method: ${r.inScope ? (r.end >= S.settings.reformDate ? 'CGT reform — market value method at ' + date(S.settings.reformDate) + ' + CPI indexation' : 'Discount method (reform applies from ' + date(S.settings.reformDate) + ')') : 'Discount method (entity excluded from reform)'} · Discount ${UI.pct(rate)}</span>`)}</div>
    ${pending ? `<div class="alert warn">Submitted for approval by <b>${esc(pending.submittedBy)}</b> on ${date(pending.submittedAt)} — snapshot net capital gain <b>${money(pending.netCapitalGain)}</b>, CF loss <b>${money(pending.closingCfLoss)}</b>. Transactions in this year are locked while pending.
      ${sodBlocked ? '<br><b>Segregation of duties:</b> you submitted this calculation, so another approver must approve it.' : !App.can('APPROVE', fundId) ? '<br>Awaiting a user with <b>Approval &amp; Lock</b> permission.' : ''}
      ${drift ? '<br><b>Live recalculation differs from the submitted snapshot</b> — reject and resubmit.' : ''}</div>` : ''}
    ${confirmed ? `<div class="alert ${drift ? 'warn' : 'ok'}">Submitted by <b>${esc(confirmed.submittedBy || '—')}</b>${confirmed.submittedAt ? ' on ' + date(confirmed.submittedAt) : ''}; approved &amp; locked by <b>${esc(confirmed.confirmedBy)}</b> on ${date(confirmed.confirmedAt)}. ${drift ? `<b>Live recalculation differs from the confirmed result</b> (confirmed NCG ${money(confirmed.netCapitalGain)}, CF loss ${money(confirmed.closingCfLoss)}). Reopen the year in Tax History to re-confirm.` : 'Live recalculation agrees with the confirmed snapshot.'}</div>` : ''}
    ${priorOpen.length ? `<div class="alert warn">Prior year(s) not confirmed: ${priorOpen.map((x) => `<a href="#/cgt?fund=${fundId}&fy=${x.fy}">${esc(x.label)}</a>`).join(', ')}. Confirm them first so the carried-forward loss rolls correctly.</div>` : ''}
    ${r.warnings.length ? `<div class="alert warn"><b>Warnings</b><ul>${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
    <div class="kpis">
      <div class="kpi"><div class="l">Gross capital gains</div><div class="v">${money(r.gross.DISCOUNT + r.gross.NON_DISCOUNT + r.gross.INDEXED)}</div><div class="s">${r.lines.filter((l) => l.gain > 0).length} gain line(s)</div></div>
      <div class="kpi"><div class="l">Current-year capital losses</div><div class="v">${money(r.currentLoss)}</div></div>
      <div class="kpi"><div class="l">Opening carried-forward loss</div><div class="v">${money(r.openingCfLoss)}</div><div class="s">${esc(r.openingSource)}</div></div>
      <div class="kpi hl"><div class="l">Net capital gain</div><div class="v">${money(r.netCapitalGain)}</div><div class="s">after losses &amp; ${UI.pct(rate, 0)} discount</div></div>
      <div class="kpi hl"><div class="l">Closing carried-forward loss</div><div class="v">${money(r.closingCfLoss)}</div><div class="s">to ${esc(E.fyLabel(fund, fy + 1))}</div></div>
    </div>
    <div class="grid2" style="grid-template-columns: 3fr 2fr">
      <div class="panel"><div class="hd">Net capital gain calculation (method statement)</div><div class="bd flush">
        <table class="dt"><thead><tr><th>Bucket</th><th class="r">Gross gain</th><th class="r">Current-yr loss applied</th><th class="r">CF loss applied</th><th class="r">Remaining</th></tr></thead><tbody>
        ${r.application.map((a) => `<tr><td>${esc(bucketName[a.bucket])}</td><td class="r">${money(a.gross)}</td><td class="r">${money(-a.currentLossApplied)}</td><td class="r">${money(-a.cfLossApplied)}</td><td class="r"><b>${money(a.remaining)}</b></td></tr>`).join('')}
        <tr class="sub"><td>Less: CGT discount ${UI.pct(rate, 2)} on remaining discountable gains</td><td></td><td></td><td></td><td class="r">${money(-r.discountApplied)}</td></tr>
        </tbody><tfoot><tr><td>Net capital gain</td><td class="r">${money(r.gross.DISCOUNT + r.gross.NON_DISCOUNT + r.gross.INDEXED)}</td><td class="r">${money(-r.currentLossUsed)}</td><td class="r">${money(-r.cfLossUsed)}</td><td class="r">${money(r.netCapitalGain)}</td></tr></tfoot></table>
      </div></div>
      <div class="panel"><div class="hd">Capital loss roll-forward</div><div class="bd"><dl class="kv">
        <dt>Opening CF loss</dt><dd>${money(r.openingCfLoss)}</dd>
        <dt>+ Current-year losses</dt><dd>${money(r.currentLoss)}</dd>
        <dt>− Current-year losses used</dt><dd>${money(-r.currentLossUsed)}</dd>
        <dt>− CF losses used</dt><dd>${money(-r.cfLossUsed)}</dd>
        <dt><b>Closing CF loss</b></dt><dd><b>${money(r.closingCfLoss)}</b></dd>
      </dl>
      <p class="muted" style="margin-top:12px">Order: current-year losses are applied before prior-year net capital losses; both are applied before the CGT discount, in bucket order ${(S.settings.lossOrder || []).map((b) => b.replace('_', '-').toLowerCase()).join(' → ')} (see Tax Settings).</p>
      ${r.inScope && r.end >= S.settings.reformDate ? `<div class="alert" style="margin:10px 0 0"><b>30% minimum tax:</b> post-reform indexed gains after losses ${money(r.minTax.base)} × ${UI.pct(r.minTax.rate, 0)} = <b>${money(r.minTax.amount)}</b> minimum tax (reported for beneficiaries / taxpayer level).</div>` : ''}
      </div></div>
    </div>
    <div class="panel"><div class="hd">Summary by category</div><div class="bd flush"><table class="dt"><thead><tr><th>Category</th><th class="r">Lines</th><th class="r">Amount</th></tr></thead><tbody>
      ${['DISCOUNT', 'NON_DISCOUNT', 'INDEXED', 'LOSS'].map((c) => { const ls = r.lines.filter((l) => l.category === c); return `<tr><td>${App.catBadge(c)}</td><td class="r">${ls.length}</td><td class="r">${money(ls.reduce((a, l) => a + l.gain, 0))}</td></tr>`; }).join('')}
    </tbody></table></div></div>
    <div class="panel"><div class="hd">CGT event lines — ${esc(r.fyLabel)}</div><div id="lines"></div></div>`;

    App.bindFundBar(main, (v) => location.hash = '#/cgt' + qs({ fund: v }));
    main.querySelector('#fy').onchange = (e) => location.hash = '#/cgt' + qs({ fund: fundId, fy: e.target.value });
    table(main.querySelector('#lines'), { rows: r.lines, columns: App.cgtLineColumns(true), empty: 'No CGT events in this financial year.',
      foot: (rows) => { const cols = App.cgtLineColumns(true); return cols.map((c, i) => c.key === 'gain' ? `<b>${money(rows.reduce((a, l) => a + l.gain, 0))}</b>` : i === 0 ? 'Total' : ''); } });
    const summary = `<dl class="kv"><dt>Fund</dt><dd>${esc(fund.code)} — ${esc(fund.name)}</dd><dt>Year</dt><dd>${esc(r.fyLabel)}</dd>
      <dt>Net capital gain</dt><dd><b>${money(r.netCapitalGain)}</b></dd><dt>CF loss to next year</dt><dd><b>${money(r.closingCfLoss)}</b></dd></dl>
      ${priorOpen.length ? '<div class="alert warn" style="margin-top:10px">Prior years are not approved yet — the opening carried-forward loss may change.</div>' : ''}`;
    const tag = `${fundId}/${fy}`;
    const on = (id, fn) => { const b = main.querySelector('#' + id); if (b) b.onclick = fn; };
    on('submit', async () => {
      if (!await UI.ask(`Submit ${r.fyLabel} for approval?`, summary + '<p class="muted">The result is snapshotted and transactions in this year are locked until approved or rejected.</p>', { ok: 'Submit' })) return;
      Store.submitFY(S, fundId, fy, me);
      App.audit('SUBMIT', 'TaxCalculation', tag, `${r.fyLabel} submitted for approval — NCG ${r.netCapitalGain.toFixed(2)}, CF loss ${r.closingCfLoss.toFixed(2)}`, { fundId });
      toast(`${r.fyLabel} submitted for approval`); App.render();
    });
    on('direct', async () => {
      if (!await UI.ask(`Approve & lock ${r.fyLabel}?`, summary, { ok: 'Approve & Lock' })) return;
      Store.submitFY(S, fundId, fy, me); Store.approveFY(S, fundId, fy, me);
      App.audit('APPROVE_LOCK', 'TaxCalculation', tag, `${r.fyLabel} approved and locked (direct) — NCG ${r.netCapitalGain.toFixed(2)}, CF loss ${r.closingCfLoss.toFixed(2)}`, { fundId });
      toast(`${r.fyLabel} approved & locked`); App.render();
    });
    on('approve', async () => {
      if (!await UI.ask(`Approve & lock ${r.fyLabel}?`, summary + (drift ? '<div class="alert err">Live recalculation differs from the submitted snapshot.</div>' : '') + `<p class="muted">Submitted by ${esc(pending.submittedBy)}. Closing CF loss becomes ${esc(E.fyLabel(fund, fy + 1))}'s opening balance.</p>`, { ok: 'Approve & Lock' })) return;
      Store.approveFY(S, fundId, fy, me);
      App.audit('APPROVE_LOCK', 'TaxCalculation', tag, `${r.fyLabel} approved and locked — NCG ${pending.netCapitalGain.toFixed(2)}, CF loss ${pending.closingCfLoss.toFixed(2)} (submitted by ${pending.submittedBy})`, { fundId });
      toast(`${r.fyLabel} approved & locked`); App.render();
    });
    on('reject', async () => {
      const ok = await UI.ask(`Reject ${r.fyLabel}?`, 'The submission is returned to draft and the year is unlocked.', { ok: 'Reject', danger: true, reason: 'Reason for rejection' });
      if (!ok) return;
      Store.rejectFY(S, fundId, fy);
      App.audit('REJECT', 'TaxCalculation', tag, `${r.fyLabel} rejected — ${ok.reason}`, { fundId });
      toast('Submission rejected'); App.render();
    });
    on('withdraw', async () => {
      if (!await UI.ask(`Withdraw ${r.fyLabel} submission?`, 'The year returns to draft and is unlocked.', { ok: 'Withdraw' })) return;
      Store.rejectFY(S, fundId, fy);
      App.audit('WITHDRAW', 'TaxCalculation', tag, `${r.fyLabel} submission withdrawn by submitter`, { fundId });
      toast('Submission withdrawn'); App.render();
    });
    main.querySelector('#csv').onclick = () => {
      const head = ['date', 'txId', 'cgtEvent', 'position', 'parcel', 'cgtDate', 'segment', 'units', 'proceeds', 'costBase', 'indexFactor', 'indexedCostBase', 'gain', 'category'];
      const rows = r.lines.map((l) => [l.date, l.txId, l.cgtEvent, (App.pos(l.positionId) || {}).name, l.lotId, l.cgtDate, l.component, l.units, l.proceeds, l.costBase, l.indexFactor || '', l.indexedCostBase || '', l.gain, l.category]);
      const csv = [head, ...rows].map((x) => x.map((v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`).join(',')).join('\n');
      UI.download(csv, `cgt_${fund.code}_${fy}.csv`);
      App.activity('EXPORT', 'TaxCalculation', `${fundId}/${fy}`, `Exported ${r.lines.length} CGT lines (${fund.code} ${r.fyLabel})`, fundId);
    };
  });

  /* ======================= PAST TAX HISTORY ======================= */
  App.route(/^\/tax-history$/, (main, _, q) => {
    const S = App.S, fundId = App.fundId(q), fund = App.fund(fundId);
    const rows = S.taxResults.filter((r) => r.fundId === fundId && r.status === 'Confirmed').sort((a, b) => b.fy - a.fy);
    const pend = S.taxResults.filter((r) => r.status === 'Pending Approval' && App.canSeeFund(r.fundId));
    const sel = q.fy ? rows.find((r) => r.fy === Number(q.fy)) : null;
    main.innerHTML = pageHead({ crumbs: [['Tax'], ['Tax History']], title: 'Past Tax History', sub: 'Confirmed capital gain / loss results — closing carried-forward loss becomes next year\'s opening balance',
      actions: `<a class="btn primary" href="#/cgt?fund=${fundId}">Go to calculation</a>` }) + `
    ${pend.length ? `<div class="panel"><div class="hd">Pending approval (all funds)</div><div class="bd flush"><table class="dt"><thead><tr><th>Fund</th><th>Year</th><th class="r">Net capital gain</th><th class="r">CF loss</th><th>Submitted</th><th></th></tr></thead><tbody>
      ${pend.map((p) => `<tr><td>${App.fundLink(p.fundId)}</td><td>${esc(p.fyLabel)}</td><td class="r">${money(p.netCapitalGain)}</td><td class="r">${money(p.closingCfLoss)}</td><td>${esc(p.submittedBy)} · ${date(p.submittedAt)}</td><td><a class="btn sm" href="#/cgt?fund=${p.fundId}&fy=${p.fy}">Review</a></td></tr>`).join('')}</tbody></table></div></div>` : ''}
    <div class="panel">${App.fundBar(fundId)}<div id="t"></div></div>
    ${sel ? `<div class="panel"><div class="hd">${esc(sel.fyLabel)} — confirmed snapshot<div class="right"><a href="#/tax-history?fund=${fundId}">close</a></div></div><div class="bd">
      <div class="grid2"><dl class="kv">
        <dt>Period</dt><dd>${date(sel.start)} – ${date(sel.end)}</dd><dt>Discount rate</dt><dd>${UI.pct(sel.discountRate)}</dd>
        <dt>Discountable gains</dt><dd>${money(sel.gross.DISCOUNT)}</dd><dt>Non-discount gains</dt><dd>${money(sel.gross.NON_DISCOUNT)}</dd><dt>Indexed gains</dt><dd>${money(sel.gross.INDEXED)}</dd>
        <dt>Current-year losses</dt><dd>${money(sel.currentLoss)}</dd><dt>Discount applied</dt><dd>${money(sel.discountApplied)}</dd>
      </dl><dl class="kv">
        <dt>Opening CF loss</dt><dd>${money(sel.openingCfLoss)} <span class="muted">${esc(sel.openingSource)}</span></dd><dt>CF loss used</dt><dd>${money(sel.cfLossUsed)}</dd>
        <dt>Net capital gain</dt><dd><b>${money(sel.netCapitalGain)}</b></dd><dt>Closing CF loss</dt><dd><b>${money(sel.closingCfLoss)}</b></dd>
        <dt>Submitted</dt><dd>${esc(sel.submittedBy || '—')} · ${date(sel.submittedAt)}</dd><dt>Approved &amp; locked</dt><dd>${esc(sel.confirmedBy)} · ${date(sel.confirmedAt)}</dd><dt>Snapshot ID</dt><dd class="mono">${esc(sel.id)}</dd>
      </dl></div></div><div id="sl"></div></div>` : ''}`;
    App.bindFundBar(main, (v) => location.hash = '#/tax-history' + qs({ fund: v }));
    const latest = rows[0];
    table(main.querySelector('#t'), {
      rows, search: false, empty: `No confirmed years for ${esc(fund.code)}. Confirm a year on the Capital Gain / Loss page.`, href: (r) => `/tax-history?fund=${fundId}&fy=${r.fy}`,
      columns: [
        { key: 'fy', label: 'Financial year', fmt: (r) => `<b>${esc(r.fyLabel)}</b>` },
        { key: 'end', label: 'Period', fmt: (r) => `${date(r.start)} – ${date(r.end)}` },
        { label: 'Gross gains', r: true, sort: (r) => r.gross.DISCOUNT + r.gross.NON_DISCOUNT + r.gross.INDEXED, fmt: (r) => money(r.gross.DISCOUNT + r.gross.NON_DISCOUNT + r.gross.INDEXED) },
        { key: 'currentLoss', label: 'Current-yr losses', r: true, fmt: (r) => money(r.currentLoss) },
        { key: 'openingCfLoss', label: 'Opening CF loss', r: true, fmt: (r) => money(r.openingCfLoss) },
        { key: 'cfLossUsed', label: 'CF loss used', r: true, fmt: (r) => money(r.cfLossUsed) },
        { key: 'discountApplied', label: 'Discount', r: true, fmt: (r) => money(r.discountApplied) },
        { key: 'netCapitalGain', label: 'Net capital gain', r: true, fmt: (r) => `<b>${money(r.netCapitalGain)}</b>` },
        { key: 'closingCfLoss', label: 'CF loss → next year', r: true, fmt: (r) => `<b>${money(r.closingCfLoss)}</b>` },
        { key: 'submittedBy', label: 'Prepared by', fmt: (r) => esc(r.submittedBy || '—') },
        { key: 'confirmedAt', label: 'Approved & locked', fmt: (r) => `${date(r.confirmedAt)} <span class="muted">${esc(r.confirmedBy)}</span>` },
        { label: '', nosort: true, fmt: (r) => r === latest && App.can('APPROVE', fundId) ? `<button class="btn sm danger" data-reopen="${r.fy}">Reopen</button>` : '' },
      ],
      after: (el) => el.querySelectorAll('[data-reopen]').forEach((b) => b.onclick = async () => {
        const fy = Number(b.dataset.reopen);
        const ok = await UI.ask(`Reopen ${E.fyLabel(fund, fy)}?`, 'The approved snapshot is removed and transactions in this year are unlocked. It must be resubmitted and approved again.', { ok: 'Reopen', danger: true, reason: 'Reason for reopening' });
        if (!ok) return;
        const old = S.taxResults.find((x) => x.fundId === fundId && x.fy === fy);
        Store.reopenFY(S, fundId, fy);
        App.audit('REOPEN', 'TaxCalculation', `${fundId}/${fy}`, `${E.fyLabel(fund, fy)} reopened — ${ok.reason} (was NCG ${old.netCapitalGain.toFixed(2)}, CF loss ${old.closingCfLoss.toFixed(2)})`, { fundId });
        toast('Year reopened'); App.render();
      }),
    });
    if (sel) table(main.querySelector('#sl'), { rows: sel.lines, columns: App.cgtLineColumns(true) });
  });

  /* ======================= MARKET VALUES ======================= */
  App.route(/^\/prices$/, (main, _, q) => {
    const S = App.S;
    const st = { security: q.security || '', date: q.date || UI.today(), tab: q.tab || (q.security ? 'single' : 'bulk') };
    const draw = () => {
      const reformCheck = S.settings.mvValuationDate;
      main.innerHTML = pageHead({ crumbs: [['Valuation'], ['Market Values']], title: 'Market Values', sub: 'Security prices by date — used for holdings valuation and the reform market value reset' }) + `
      <div class="tabs"><a href="#" data-tab="bulk" class="${st.tab === 'bulk' ? 'on' : ''}">Enter prices for a date</a><a href="#" data-tab="single" class="${st.tab === 'single' ? 'on' : ''}">Price history by security</a><a href="#" data-tab="reform" class="${st.tab === 'reform' ? 'on' : ''}">Reform valuation (${date(reformCheck)})</a></div>
      <div id="body"></div>`;
      main.querySelectorAll('[data-tab]').forEach((a) => a.onclick = (e) => { e.preventDefault(); st.tab = a.dataset.tab; draw(); });
      const body = main.querySelector('#body');
      if (st.tab === 'bulk' || st.tab === 'reform') {
        const d = st.tab === 'reform' ? reformCheck : st.date;
        const held = new Set();
        if (st.tab === 'reform') for (const f of S.funds) if (E.reformApplies(f)) E.replayFund(S, f.id, d).lots.forEach((l) => held.add(App.pos(l.positionId).securityId));
        const secs = st.tab === 'reform' ? S.securities.filter((s) => held.has(s.id)) : S.securities;
        body.innerHTML = `${st.tab === 'reform' ? `<div class="alert">Market value method: parcels held by in-scope funds at the reform date are reset to market value. Enter the closing price on ${date(d)} for every security below. ${secs.length} securities held.</div>` : ''}
        <div class="panel"><div class="toolbar"><label>Price date<input type="date" id="pd" value="${d}" ${st.tab === 'reform' ? 'readonly' : ''}></label><label>Source<select id="src"><option>Manual</option><option>Aladdin</option><option>Exchange close</option><option>Fund manager</option><option>Scenario</option></select></label><span class="grow"></span>${App.can('EDIT') ? '<button class="btn primary" id="saveAll">Save prices</button>' : '<span class="muted">View only</span>'}</div>
        <div class="tbl-wrap"><table class="dt"><thead><tr><th>Security</th><th>BCUSIP</th><th class="r">Previous price</th><th>Prev. date</th><th class="r">Price on ${date(d)}</th><th>Status</th></tr></thead><tbody>
        ${secs.map((s) => { const ex = S.prices.find((p) => p.securityId === s.id && p.date === d); 
          const before = S.prices.filter((p) => p.securityId === s.id && p.date < d).sort((a, b) => b.date.localeCompare(a.date))[0];
          return `<tr><td><b>${esc(s.ticker)}</b> ${esc(s.name)}</td><td class="mono">${esc(s.bcusip)}</td><td class="r">${before ? money(before.price, { dp: 4 }) : '—'}</td><td>${before ? date(before.date) : '—'}</td>
          <td class="r"><input type="number" class="num" step="any" style="width:120px" data-sec="${s.id}" value="${ex ? ex.price : ''}"></td><td>${ex ? badge('Saved', 'green') : badge('Missing', st.tab === 'reform' ? 'red' : '')}</td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">No securities</td></tr>'}
        </tbody></table></div></div>`;
        const pd = body.querySelector('#pd'); pd.onchange = () => { st.date = pd.value; draw(); };
        if (App.can('EDIT')) body.querySelector('#saveAll').onclick = () => {
          const src = body.querySelector('#src').value; let n = 0;
          body.querySelectorAll('input[data-sec]').forEach((i) => {
            if (i.value === '') return;
            const old = S.prices.find((p) => p.securityId === i.dataset.sec && p.date === d);
            if (old && Number(old.price) === Number(i.value)) return;
            S.prices = S.prices.filter((p) => !(p.securityId === i.dataset.sec && p.date === d));
            const row = { securityId: i.dataset.sec, date: d, price: Number(i.value), source: src };
            S.prices.push(row); n++;
            App.audit(old ? 'UPDATE' : 'CREATE', 'Price', `${App.sec(row.securityId).ticker}@${d}`, `Price ${App.sec(row.securityId).ticker} ${d}: ${old ? old.price + ' → ' : ''}${row.price}`, { before: old, after: row });
          });
          App.save(); toast(`${n} price(s) saved for ${date(d)}`); draw();
        };
      } else {
        const sid = st.security || (S.securities[0] || {}).id;
        const rows = S.prices.filter((p) => p.securityId === sid).sort((a, b) => b.date.localeCompare(a.date));
        body.innerHTML = `<div class="grid2" style="grid-template-columns: 2fr 1fr">
          <div class="panel"><div class="toolbar"><label>Security<select id="sec">${App.secOptions().map((o) => `<option value="${o[0]}" ${o[0] === sid ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label></div><div id="t"></div></div>
          <form class="panel" id="frm" ${App.can('EDIT') ? '' : 'hidden'}><div class="hd">Add / update price</div><div class="bd"><div class="form" style="grid-template-columns:1fr">
            ${field({ name: 'date', label: 'Date', type: 'date', value: UI.today(), required: true })}
            ${field({ name: 'price', label: 'Price', type: 'number', required: true })}
            ${field({ name: 'source', label: 'Source', type: 'select', blank: false, options: [['Manual', 'Manual'], ['Aladdin', 'Aladdin'], ['Exchange close', 'Exchange close'], ['Fund manager', 'Fund manager']] })}
          </div></div><div class="form-actions"><button class="btn primary">Save price</button></div></form></div>`;
        body.querySelector('#sec').onchange = (e) => { st.security = e.target.value; draw(); };
        table(body.querySelector('#t'), { search: false, rows, empty: 'No prices', columns: [
          { key: 'date', label: 'Date', fmt: (p) => date(p.date) }, { key: 'price', label: 'Price', r: true, fmt: (p) => money(p.price, { dp: 4 }) }, { key: 'source', label: 'Source' },
          { label: '', nosort: true, fmt: (p) => App.can('EDIT') ? `<button class="btn sm danger" data-del="${p.date}">Delete</button>` : '' }],
          after: (el) => el.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => {
            const old = S.prices.find((p) => p.securityId === sid && p.date === b.dataset.del);
            S.prices = S.prices.filter((p) => p !== old);
            App.audit('DELETE', 'Price', `${App.sec(sid).ticker}@${old.date}`, `Price ${App.sec(sid).ticker} ${old.date} (${old.price}) deleted`, { before: old });
            draw(); }) });
        body.querySelector('#frm').onsubmit = (e) => {
          e.preventDefault(); const v = readForm(e.target);
          if (!App.can('EDIT')) return App.deny(main, 'EDIT', 'Entering prices');
          const old = S.prices.find((p) => p.securityId === sid && p.date === v.date);
          S.prices = S.prices.filter((p) => p !== old);
          const row = { securityId: sid, date: v.date, price: v.price, source: v.source };
          S.prices.push(row);
          App.audit(old ? 'UPDATE' : 'CREATE', 'Price', `${App.sec(sid).ticker}@${v.date}`, `Price ${App.sec(sid).ticker} ${v.date}: ${old ? old.price + ' → ' : ''}${v.price}`, { before: old, after: row });
          toast('Price saved'); draw();
        };
      }
    };
    draw();
  });

  /* ======================= HOLDINGS ======================= */
  App.route(/^\/holdings$/, (main, _, q) => {
    const S = App.S, fundId = App.fundId(q), asOf = q.asOf || UI.today();
    const h = E.holdings(S, fundId, asOf);
    const tot = { cb: h.rows.reduce((a, r) => a + r.costBase, 0), mv: h.rows.reduce((a, r) => a + (r.mv || 0), 0) };
    const stale = h.rows.filter((r) => !r.price || (Date.parse(asOf) - Date.parse(r.price.date)) / 86400000 > 31);
    main.innerHTML = pageHead({ crumbs: [['Valuation'], ['Holdings']], title: 'Holdings', sub: `Running balance in units and market value at ${date(asOf)} — latest available price on or before that date`,
      actions: `<a class="btn" href="#/lots?fund=${fundId}&asOf=${asOf}">View tax lots</a>` }) + `
    <div class="kpis">
      <div class="kpi"><div class="l">Positions</div><div class="v">${h.rows.length}</div></div>
      <div class="kpi"><div class="l">Cost base</div><div class="v">${money(tot.cb)}</div></div>
      <div class="kpi hl"><div class="l">Market value</div><div class="v">${money(tot.mv)}</div></div>
      <div class="kpi"><div class="l">Unrealised gain / (loss)</div><div class="v">${money(tot.mv - tot.cb)}</div></div>
    </div>
    ${stale.length ? `<div class="alert warn">${stale.length} position(s) priced with a price older than 31 days or missing: ${stale.map((r) => esc(r.position.name)).join(', ')}. <a href="#/prices?date=${asOf}">Enter prices</a></div>` : ''}
    <div class="panel">${App.fundBar(fundId, `<label>As at date<input type="date" id="asOf" value="${asOf}"></label>`)}<div id="t"></div></div>`;
    App.bindFundBar(main, (v) => location.hash = '#/holdings' + qs({ fund: v, asOf }));
    main.querySelector('#asOf').onchange = (e) => location.hash = '#/holdings' + qs({ fund: fundId, asOf: e.target.value });
    table(main.querySelector('#t'), {
      rows: h.rows, href: (r) => `/positions/${r.positionId}?asOf=${asOf}`, empty: 'No holdings at this date.',
      columns: [
        { label: 'Position', sort: (r) => r.position.name, text: (r) => r.position.name, fmt: (r) => `<b>${esc(r.position.name)}</b> <span class="muted mono">${r.positionId}</span>` },
        { label: 'Security', sort: (r) => App.secLabel(r.position.securityId), fmt: (r) => esc(App.secLabel(r.position.securityId)) },
        { label: 'BCUSIP', nosort: true, fmt: (r) => `<span class="mono">${esc(App.sec(r.position.securityId).bcusip)}</span>` },
        { key: 'lots', label: 'Parcels', r: true },
        { key: 'units', label: 'Units', r: true, fmt: (r) => `<b>${units(r.units)}</b>` },
        { key: 'costBase', label: 'Cost base', r: true, fmt: (r) => money(r.costBase) },
        { label: 'Price', r: true, sort: (r) => r.price ? r.price.price : 0, fmt: (r) => r.price ? money(r.price.price, { dp: 4 }) : '<span class="neg">none</span>' },
        { label: 'Price date', sort: (r) => r.price ? r.price.date : '', fmt: (r) => r.price ? date(r.price.date) : '—' },
        { key: 'mv', label: 'Market value', r: true, fmt: (r) => `<b>${money(r.mv)}</b>` },
        { key: 'unrealised', label: 'Unrealised G/(L)', r: true, fmt: (r) => money(r.unrealised, { color: true }) },
        { label: 'Weight', r: true, sort: (r) => r.mv || 0, fmt: (r) => tot.mv ? UI.pct((r.mv || 0) / tot.mv, 1) : '—' },
      ],
      foot: (rows) => ['Total', '', '', '', '', money(rows.reduce((a, r) => a + r.costBase, 0)), '', '', money(rows.reduce((a, r) => a + (r.mv || 0), 0)), money(rows.reduce((a, r) => a + (r.unrealised || 0), 0)), ''],
    });
  });

  /* ======================= TAX LOTS ======================= */
  App.route(/^\/lots$/, (main, _, q) => {
    const S = App.S, fundId = App.fundId(q), asOf = q.asOf || UI.today();
    const st = E.replayFund(S, fundId, asOf);
    main.innerHTML = pageHead({ crumbs: [['Valuation'], ['Tax Lots']], title: 'Tax Lots (Parcels)', sub: `Open parcels with CGT acquisition dates at ${date(asOf)}` }) + `
    <div class="panel">${App.fundBar(fundId, `<label>As at date<input type="date" id="asOf" value="${asOf}"></label>`)}<div id="t"></div></div>`;
    App.bindFundBar(main, (v) => location.hash = '#/lots' + qs({ fund: v, asOf }));
    main.querySelector('#asOf').onchange = (e) => location.hash = '#/lots' + qs({ fund: fundId, asOf: e.target.value });
    const cols = App.lotColumns(asOf);
    cols.splice(1, 0, { label: 'Position', sort: (l) => App.pos(l.positionId).name, text: (l) => App.pos(l.positionId).name, fmt: (l) => App.posLink(l.positionId) });
    cols.splice(6, 0, { label: 'Unrealised', r: true, nosort: true, fmt: (l) => { const p = E.priceOn(S, App.pos(l.positionId).securityId, asOf); return p ? money(l.units * p.price - l.costBase, { color: true }) : '—'; } });
    table(main.querySelector('#t'), { rows: st.lots, columns: cols, empty: 'No open parcels' });
  });

  /* ======================= CPI ======================= */
  App.route(/^\/cpi$/, (main) => {
    const S = App.S;
    const rows = S.cpi.slice().sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));
    main.innerHTML = pageHead({ crumbs: [['Reference'], ['CPI Index']], title: 'CPI Index', sub: 'ABS CPI (All groups, weighted average of eight capital cities) used for post-reform cost base indexation' }) + `
    <div class="alert warn">Seeded values are <b>sample data</b>. Replace with ABS 6401.0 published figures before use. Indexation factor = CPI of the quarter ending on/before the CGT event ÷ CPI of the quarter ending on/before the index base date (rounded to 3 d.p., minimum 1.000).</div>
    <div class="grid2" style="grid-template-columns: 2fr 1fr"><div class="panel" id="t"></div>
    <form class="panel" id="frm" ${App.can('EDIT') ? '' : 'hidden'}><div class="hd">Add / update quarter</div><div class="bd"><div class="form" style="grid-template-columns:1fr">
      ${field({ name: 'quarter', label: 'Quarter (YYYY-Qn)', required: true, placeholder: '2027-Q1' })}
      ${field({ name: 'index', label: 'Index value', type: 'number', required: true })}
      ${field({ name: 'status', label: 'Status', type: 'select', blank: false, options: [['Published', 'Published'], ['Projected', 'Projected']] })}
    </div></div><div class="form-actions"><button class="btn primary">Save</button></div></form></div>`;
    table(main.querySelector('#t'), { search: false, rows, columns: [
      { key: 'quarter', label: 'Quarter' }, { key: 'periodEnd', label: 'Period end', fmt: (c) => date(c.periodEnd) },
      { key: 'index', label: 'Index', r: true, fmt: (c) => c.index.toFixed(1) }, { key: 'status', label: 'Status', fmt: (c) => badge(c.status, c.status === 'Published' ? 'green' : 'amber') }] });
    main.querySelector('#frm').onsubmit = (e) => {
      e.preventDefault(); const v = readForm(e.target);
      const m = /^(\d{4})-Q([1-4])$/.exec(v.quarter); if (!m) return toast('Quarter must be YYYY-Qn', true);
      const mo = Number(m[2]) * 3; const end = `${m[1]}-${String(mo).padStart(2, '0')}-${mo === 6 || mo === 9 ? 30 : 31}`;
      const old = S.cpi.find((c) => c.quarter === v.quarter);
      const row = { quarter: v.quarter, periodEnd: end, index: v.index, status: v.status };
      S.cpi = S.cpi.filter((c) => c !== old); S.cpi.push(row);
      App.audit(old ? 'UPDATE' : 'CREATE', 'CPI', v.quarter, `CPI ${v.quarter}: ${old ? old.index + ' → ' : ''}${v.index}`, { before: old, after: row });
      toast('CPI saved'); App.render();
    };
  });

  /* ======================= SETTINGS ======================= */
  App.route(/^\/settings$/, (main) => {
    const S = App.S, st = S.settings;
    const ORD = { NON_DISCOUNT: 'Non-discount', INDEXED: 'Indexed', DISCOUNT: 'Discountable' };
    const perms = [['NON_DISCOUNT', 'INDEXED', 'DISCOUNT'], ['INDEXED', 'NON_DISCOUNT', 'DISCOUNT'], ['NON_DISCOUNT', 'DISCOUNT', 'INDEXED'], ['DISCOUNT', 'NON_DISCOUNT', 'INDEXED']];
    main.innerHTML = pageHead({ crumbs: [['Reference'], ['Tax Settings']], title: 'Tax Settings', sub: 'Global CGT parameters' }) + `
    <form class="panel" id="frm"><div class="bd"><div class="form cols3">
      <div class="form-section">2026 CGT reform (Treasury Laws Amendment (Tax Reform No.1) 2026)</div>
      ${field({ name: 'reformDate', label: 'Reform start date', type: 'date', value: st.reformDate, help: 'Discount replaced by CPI indexation for in-scope entities' })}
      ${field({ name: 'mvValuationDate', label: 'Market value reset price date', type: 'date', value: st.mvValuationDate, help: 'Price date used for the market value method' })}
      ${field({ name: 'minTaxRate', label: 'Minimum tax rate on post-reform gains', type: 'number', value: st.minTaxRate })}
      <div class="form-section">CGT discount rates (pre-reform / excluded entities)</div>
      ${field({ name: 'TRUST', label: 'Trusts', type: 'number', value: st.discountRates.TRUST })}
      ${field({ name: 'SUPER', label: 'Complying super funds', type: 'number', value: Math.round(st.discountRates.SUPER * 1e6) / 1e6 })}
      ${field({ name: 'COMPANY', label: 'Companies', type: 'number', value: st.discountRates.COMPANY })}
      <div class="form-section">Capital loss application</div>
      <div class="form-section">Controls</div>
      ${field({ name: 'requireSoD', label: 'Segregation of duties — approver must be different from the submitter', type: 'checkbox', value: st.requireSoD !== false, span: 'span2' })}
      ${field({ name: 'logPageViews', label: 'Record page views in the activity audit trail', type: 'checkbox', value: st.logPageViews !== false })}
      ${field({ name: 'lossOrder', label: 'Order of applying losses to gains', type: 'select', blank: false, span: 'span2', value: st.lossOrder.join(','), options: perms.map((p) => [p.join(','), p.map((x) => ORD[x]).join(' → ')]),
        help: 'Taxpayers may choose the order; applying losses to non-discount gains first usually minimises net capital gain.' })}
    </div></div>
    <div class="form-actions">${App.can('ADMIN') ? '<button type="button" class="btn danger" id="reset">Reset demo data</button>' : ''}<span style="flex:1"></span>${App.can('APPROVE') ? '<button class="btn primary">Save settings</button>' : '<span class="muted">Changing tax settings requires Approval &amp; Lock permission</span>'}</div></form>
    <div class="panel"><div class="hd">Notes on the model</div><div class="bd help" style="border:0">
      <ul>
        <li><b>Market value method</b>: for funds where the reform applies, every parcel held at the reform date is deemed reset to market value (price on the reset price date). On a later disposal, the gain is split into a <b>pre-reform segment</b> (MV − original cost base, discount if held &gt; 12 months) and a <b>post-reform segment</b> (proceeds − MV cost base, CPI-indexed if held &gt; 12 months, no discount).</li>
        <li>MITs, AMITs and complying super funds are excluded from the reform and keep the discount (override per fund).</li>
        <li>Capital losses are calculated on the unindexed reduced cost base. Indexation cannot create or increase a loss.</li>
        <li>Current-year capital losses are applied before carried-forward net capital losses; any unused amount is carried forward and becomes next year's opening balance when the year is confirmed.</li>
        <li>Prototype only — not tax advice. Validate against the enacted legislation and ATO guidance.</li>
      </ul></div></div>`;
    main.querySelector('#frm').onsubmit = (e) => {
      e.preventDefault(); const v = readForm(e.target);
      if (!App.can('APPROVE')) return App.deny(main, 'APPROVE', 'Changing tax settings');
      const before = JSON.parse(JSON.stringify(st));
      Object.assign(st, { reformDate: v.reformDate, mvValuationDate: v.mvValuationDate, minTaxRate: v.minTaxRate, lossOrder: v.lossOrder.split(','), requireSoD: v.requireSoD, logPageViews: v.logPageViews });
      st.discountRates = { TRUST: v.TRUST, SUPER: v.SUPER, COMPANY: v.COMPANY };
      App.audit('UPDATE', 'Settings', 'TAX_SETTINGS', 'Tax settings updated', { before, after: st });
      toast('Settings saved');
    };
    const rb = main.querySelector('#reset');
    if (rb) rb.onclick = async () => { if (await UI.ask('Reset demo data?', 'All local data — including users and the audit trail — is deleted and the demo dataset reloaded.', { ok: 'Reset', danger: true })) { App.S = Store.reset(); toast('Demo data reloaded'); location.hash = '#/funds'; App.render(); } };
  });
})();
