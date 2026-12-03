/* Trust Tax — app shell: state, navigation, router, shared lookups */
(function (g) {
  'use strict';
  const { esc } = UI;
  const routes = [];

  const NAV = [
    ['Master Data', [
      ['/funds', '▦', 'Funds'],
      ['/securities', '◈', 'Securities'],
      ['/positions', '▤', 'Positions'],
    ]],
    ['Transactions', [
      ['/transactions', '⇄', 'Transactions'],
      ['/disposal', '⤓', 'Disposal'],
    ]],
    ['Valuation', [
      ['/prices', '$', 'Market Values'],
      ['/holdings', '▥', 'Holdings'],
      ['/lots', '☰', 'Tax Lots'],
    ]],
    ['Tax', [
      ['/cgt', '∑', 'Capital Gain / Loss'],
      ['/tax-history', '⏱', 'Tax History'],
    ]],
    ['Reference', [
      ['/cpi', '%', 'CPI Index'],
      ['/settings', '⚙', 'Tax Settings'],
    ]],
  ];

  const App = {
    S: null,
    route(re, fn) { routes.push({ re, fn }); },
    save() { Store.save(App.S); },
    fund(id) { return App.S.funds.find((f) => f.id === id); },
    sec(id) { return App.S.securities.find((s) => s.id === id); },
    pos(id) { return App.S.positions.find((p) => p.id === id); },
    fundId(q) {
      const id = (q && q.fund) || App.S.ui.fundId;
      return App.fund(id) ? id : (App.S.funds[0] || {}).id;
    },
    setFund(id) { App.S.ui.fundId = id; App.save(); const sel = document.getElementById('ctxFund'); if (sel) sel.value = id; },
    fundOptions() { return App.S.funds.map((f) => [f.id, `${f.code} — ${f.name}`]); },
    posOptions(fundId, openOnly) {
      return App.S.positions.filter((p) => p.fundId === fundId && (!openOnly || p.status !== 'Closed')).map((p) => [p.id, `${p.name} (${p.id})`]);
    },
    secOptions() { return App.S.securities.map((s) => [s.id, `${s.ticker} — ${s.name}`]); },
    fySelectOptions(fundId) {
      return App.S.financialYears.filter((x) => x.fundId === fundId).sort((a, b) => b.fy - a.fy).map((x) => [x.fy, `${x.label} (${x.status})`]);
    },
    currentFy(fund) { return Engine.fyOf(fund, UI.today()); },
    secLabel(id) { const s = App.sec(id); return s ? `${s.ticker} — ${s.name}` : id; },
    posLink(id) { const p = App.pos(id); return p ? `<a href="#/positions/${p.id}">${esc(p.name)}</a>` : esc(id); },
    fundLink(id) { const f = App.fund(id); return f ? `<a href="#/funds/${f.id}">${esc(f.code)}</a>` : esc(id); },
    txBadge(type) {
      const T = Engine.TX_TYPES[type]; if (!T) return UI.badge(type);
      const c = { Acquisition: 'green', Disposal: 'red', 'Cost Base Adjustment': 'amber', 'Corporate Action': 'purple' }[T.cat];
      return UI.badge(T.label, c);
    },
    catBadge(cat) {
      return UI.badge(Engine.CATS[cat] || cat, { DISCOUNT: 'blue', NON_DISCOUNT: 'amber', INDEXED: 'purple', LOSS: 'red' }[cat]);
    },
    fundBar(fundId, extra) {
      // Standard filter toolbar with fund selector (keeps the global context in sync)
      return `<div class="toolbar"><label>Fund<select data-fundbar>${App.fundOptions().map((o) => `<option value="${o[0]}" ${o[0] === fundId ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>${extra || ''}</div>`;
    },
    bindFundBar(root, onChange) {
      const s = root.querySelector('[data-fundbar]');
      if (s) s.onchange = () => { App.setFund(s.value); onChange(s.value); };
    },
    render,
  };

  function shell() {
    document.body.innerHTML = `
    <div class="app">
      <div class="brand"><div class="logo">TT</div>Trust Tax</div>
      <div class="topbar">
        <div class="ctx">Fund <select id="ctxFund"></select></div>
        <div class="spacer"></div>
        <span class="muted" id="ctxFy"></span>
        <div class="user"><div class="avatar">TA</div>Tax Analyst</div>
      </div>
      <nav class="side">${NAV.map(([grp, items]) => `<div class="grp">${grp}</div>${items.map(([h, ic, l]) => `<a href="#${h}" data-nav="${h}"><span class="ic">${ic}</span>${l}</a>`).join('')}`).join('')}</nav>
      <main id="main"></main>
    </div><div id="toast"></div>`;
    const sel = document.getElementById('ctxFund');
    sel.onchange = () => { App.setFund(sel.value); render(); };
  }

  function refreshCtx() {
    const sel = document.getElementById('ctxFund');
    sel.innerHTML = App.fundOptions().map((o) => `<option value="${o[0]}">${esc(o[1])}</option>`).join('');
    const fid = App.fundId();
    sel.value = fid;
    const f = App.fund(fid);
    document.getElementById('ctxFy').textContent = f ? `Current ${Engine.fyLabel(f, App.currentFy(f))} · Today ${UI.date(UI.today())}` : '';
  }

  function render() {
    const { path, query } = UI.parseHash();
    if (query.fund && App.fund(query.fund) && App.S.ui.fundId !== query.fund) { App.S.ui.fundId = query.fund; App.save(); }
    refreshCtx();
    document.querySelectorAll('nav.side a').forEach((a) => a.classList.toggle('active', path === a.dataset.nav || path.startsWith(a.dataset.nav + '/')));
    const main = document.getElementById('main');
    for (const r of routes) {
      const m = path.match(r.re);
      if (m) {
        try { r.fn(main, m.slice(1), query); } catch (e) { console.error(e); main.innerHTML = `<div class="alert err"><b>Error:</b> ${esc(e.message)}</div>`; }
        main.scrollTop = 0;
        return;
      }
    }
    main.innerHTML = `<div class="empty">Page not found: ${esc(path)}</div>`;
  }

  g.App = App;
  window.addEventListener('DOMContentLoaded', () => {
    App.S = Store.load();
    shell();
    window.addEventListener('hashchange', render);
    if (!location.hash) location.hash = '#/funds'; else render();
  });
})(window);
