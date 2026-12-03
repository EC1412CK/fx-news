/* Trust Tax — Home (landing page): menu boxes to the main pages */
(function () {
  'use strict';
  const { esc, money, badge, date } = UI;
  const E = Engine;

  App.route(/^\/home$/, (main) => {
    const S = App.S, u = App.user();
    const fundId = App.fundId(), fund = App.fund(fundId);
    const canEdit = App.can('EDIT', fundId);
    const fy = fund ? App.currentFy(fund) - 1 : null;
    const fyRow = fund && S.financialYears.find((x) => x.fundId === fundId && x.fy === fy);
    const pending = S.taxResults.filter((r) => r.status === 'Pending Approval' && App.canSeeFund(r.fundId)).length;
    const mv = fund ? E.holdings(S, fundId, UI.today()).rows.reduce((a, r) => a + (r.mv || 0), 0) : 0;
    const today = UI.today();

    // [route, icon, title, description, stat, quick-create route (shown when user can edit), visible]
    const GROUPS = [
      ['Master Data', [
        ['/funds', '▦', 'Funds', 'Trusts and funds, financial years, entity tax profile', `${App.funds().length} funds`, canEdit && '/funds/new'],
        ['/securities', '◈', 'Securities', 'Security master — VPM, Investran, Aladdin BCUSIP', `${S.securities.length} securities`, App.can('EDIT') && '/securities/new'],
        ['/positions', '▤', 'Positions', 'Fund × security holdings and their parcels', `${S.positions.filter((p) => p.fundId === fundId).length} in ${fund ? fund.code : '—'}`, canEdit && '/positions/new'],
      ]],
      ['Transactions', [
        ['/transactions', '⇄', 'Transactions', 'Purchases, cost base adjustments, corporate actions', `${S.transactions.filter((t) => t.fundId === fundId).length} in ${fund ? fund.code : '—'}`, canEdit && '/transactions/new'],
        ['/disposal', '⤓', 'Disposal', 'Sell with FIFO / LIFO / most tax-effective parcel allocation', canEdit ? 'Allocate & post' : 'Requires Edit', null, canEdit],
      ]],
      ['Valuation', [
        ['/prices', '$', 'Market Values', 'Enter security prices by date', `${S.prices.length} prices`],
        ['/holdings', '▥', 'Holdings', 'Units and market value as at any date', `MV ${Math.round(mv).toLocaleString('en-AU')}`],
        ['/lots', '☰', 'Tax Lots', 'Open parcels with CGT dates and cost base', 'Parcel view'],
      ]],
      ['Tax', [
        ['/cgt', '∑', 'Capital Gain / Loss', 'Annual calculation, losses carried forward, approval', fyRow ? `${fyRow.label}: ${fyRow.status}` : '—'],
        ['/tax-history', '⏱', 'Tax History', 'Approved & locked years and carried-forward losses', pending ? `${pending} pending approval` : 'No pending approvals', null, true, pending ? 'amber' : ''],
      ]],
      ['Reference & Administration', [
        ['/cpi', '%', 'CPI Index', 'Indexation factors for post-reform gains', `${S.cpi.length} quarters`],
        ['/settings', '⚙', 'Tax Settings', 'Reform dates, discount rates, controls', `Reform ${date(S.settings.reformDate)}`],
        ['/users', '👤', 'User Admin', 'Users, permission levels and fund access', `${S.users.filter((x) => x.status === 'Active').length} active users`, '/users/new', App.can('ADMIN')],
        ['/audit', '🛡', 'Audit Trail', 'Data changes and user activity log', `${S.audit.filter((a) => a.ts.slice(0, 10) === today).length} events today`],
      ]],
    ];

    main.innerHTML = `
      <div class="home-hero">
        <div><div class="muted">${esc(date(today))}</div><h1>Welcome, ${esc(u.name.split(' ')[0])}</h1>
          <div class="sub">${App.permBadge(u.permission)}${u.isAdmin ? ' ' + badge('Admin', 'green') : ''} · ${u.fundAccess === 'ALL' ? 'All funds' : esc(App.funds().map((f) => f.code).join(', '))}</div></div>
        ${fund ? `<div class="home-fund"><span class="muted">Working fund</span><b>${esc(fund.code)} — ${esc(fund.name)}</b><span class="muted">Current ${esc(E.fyLabel(fund, App.currentFy(fund)))} · change with the fund selector above</span></div>` : ''}
      </div>
      ${GROUPS.map(([g, items]) => {
        const vis = items.filter((it) => it[6] !== false);
        if (!vis.length) return '';
        return `<h2 class="home-grp">${esc(g)}</h2><div class="menu-grid">${vis.map(([href, ic, title, desc, stat, quick, , tone]) => `
          <a class="menu-box" href="#${href}">
            <span class="mb-ic">${ic}</span>
            <span class="mb-title">${esc(title)}</span>
            <span class="mb-desc">${esc(desc)}</span>
            <span class="mb-foot"><span class="badge ${tone || ''}">${esc(stat)}</span>${quick ? `<span class="mb-new" data-go="#${quick}${quick.startsWith('/users') || quick.startsWith('/securities') ? '' : '?fund=' + fundId}">+ New</span>` : ''}</span>
          </a>`).join('')}</div>`;
      }).join('')}`;
    main.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); location.hash = el.dataset.go; }));
  });
})();
