/* Trust Tax — app shell: state, navigation, router, shared lookups */
(function (g) {
  'use strict';
  const { esc } = UI;
  const routes = [];

  const NAV = [
    [null, [['/home', '⌂', 'Home']]],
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
    ['Administration', [
      ['/users', '👤', 'User Admin'],
      ['/audit', '🛡', 'Audit Trail'],
    ]],
  ];

  const LEVEL = { VIEW: 1, EDIT: 2, APPROVE: 3 };
  const PERM_LABEL = { VIEW: 'View', EDIT: 'Edit', APPROVE: 'Approval & Lock' };

  const App = {
    S: null,
    LEVEL, PERM_LABEL,
    /* route(re, fn, need) — need: 'EDIT' | 'APPROVE' | 'ADMIN' (default VIEW) */
    route(re, fn, need) { routes.push({ re, fn, need }); },

    /* ---------- users & permissions ---------- */
    user() { return App.S.users.find((u) => u.id === App.S.ui.userId) || App.S.users[0]; },
    userById(id) { return App.S.users.find((u) => u.id === id); },
    canSeeFund(fundId, u) {
      u = u || App.user();
      return !fundId || u.fundAccess === 'ALL' || (Array.isArray(u.fundAccess) && u.fundAccess.includes(fundId));
    },
    /* can('EDIT', fundId) / can('APPROVE', fundId) / can('ADMIN') */
    can(need, fundId) {
      const u = App.user();
      if (!u || u.status !== 'Active') return false;
      if (need === 'ADMIN') return !!u.isAdmin;
      if (LEVEL[u.permission] < LEVEL[need || 'VIEW']) return false;
      return App.canSeeFund(fundId, u);
    },
    /* Render an access-denied page and log it. Returns false so callers can `return App.deny(...)`. */
    deny(main, need, what) {
      const u = App.user();
      App.activity('ACCESS_DENIED', 'Page', location.hash.replace(/^#/, ''), `Denied: ${what || 'page'} requires ${need === 'ADMIN' ? 'user administrator' : PERM_LABEL[need]} permission`);
      main.innerHTML = `<div class="panel" style="max-width:560px;margin:40px auto"><div class="bd" style="text-align:center;padding:30px">
        <div style="font-size:34px">🔒</div><h2 style="margin:8px 0">Access denied</h2>
        <p class="muted">${esc(u.name)} has <b>${esc(PERM_LABEL[u.permission])}</b> permission${u.fundAccess === 'ALL' ? '' : ' on selected funds'}. ${esc(what || 'This page')} requires <b>${need === 'ADMIN' ? 'User administrator' : PERM_LABEL[need]}</b>.</p>
        <a class="btn" href="javascript:history.back()">Go back</a></div></div>`;
      return false;
    },
    permBadge(p) { return UI.badge(PERM_LABEL[p] || p, { VIEW: '', EDIT: 'blue', APPROVE: 'purple' }[p]); },

    /* ---------- audit trail ---------- */
    _log(category, action, entityType, entityId, summary, extra) {
      const u = App.user();
      const row = Object.assign({ id: Store.nextId(App.S, 'AUD', 7), ts: new Date().toISOString(), userId: u ? u.id : null, userName: u ? u.name : 'system',
        category, action, entityType, entityId: entityId == null ? null : String(entityId), fundId: null, summary, changes: [] }, extra || {});
      App.S.audit.push(row);
      App.save();
      return row;
    },
    /* Data change. before/after objects are diffed field-by-field. */
    audit(action, entityType, entityId, summary, o) {
      o = o || {};
      return App._log('DATA', action, entityType, entityId, summary, { fundId: o.fundId || null, changes: diff(o.before, o.after) });
    },
    /* User activity: LOGIN, LOGOUT, SWITCH_USER, PAGE_VIEW, EXPORT, ACCESS_DENIED */
    activity(action, entityType, entityId, summary, fundId) {
      return App._log('ACTIVITY', action, entityType, entityId, summary, { fundId: fundId || null });
    },
    historyLink(entityType, entityId) { return `<a class="btn" href="#/audit?entity=${encodeURIComponent(entityId)}&type=${entityType}">History</a>`; },
    save() { Store.save(App.S); },
    fund(id) { return App.S.funds.find((f) => f.id === id); },
    sec(id) { return App.S.securities.find((s) => s.id === id); },
    pos(id) { return App.S.positions.find((p) => p.id === id); },
    funds() { return App.S.funds.filter((f) => App.canSeeFund(f.id)); },
    fundId(q) {
      const id = (q && q.fund) || App.S.ui.fundId;
      return App.fund(id) && App.canSeeFund(id) ? id : (App.funds()[0] || {}).id;
    },
    setFund(id) { App.S.ui.fundId = id; App.save(); const sel = document.getElementById('ctxFund'); if (sel) sel.value = id; },
    fundOptions() { return App.funds().map((f) => [f.id, `${f.code} — ${f.name}`]); },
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
      <a class="brand" href="#/home"><div class="logo">TT</div>Trust Tax</a>
      <div class="topbar">
        <button class="menu-btn" id="menuBtn" aria-label="Menu">☰</button>
        <div class="ctx"><span class="hide-sm">Fund</span> <select id="ctxFund"></select></div>
        <div class="spacer"></div>
        <span class="muted hide-sm" id="ctxFy"></span>
        <div class="user" id="userBox" title="Switch user (demo login)"><div class="avatar" id="userAv"></div><div class="hide-sm"><div id="userName"></div><div id="userPerm" style="font-size:11px"></div></div></div>
      </div>
      <nav class="side">${NAV.map(([grp, items]) => `${grp ? `<div class="grp">${grp}</div>` : ''}${items.map(([h, ic, l]) => `<a href="#${h}" data-nav="${h}"><span class="ic">${ic}</span>${l}</a>`).join('')}`).join('')}</nav>
      <main id="main"></main>
      <div class="nav-scrim" id="scrim"></div>
    </div><div id="toast"></div>`;
    const sel = document.getElementById('ctxFund');
    sel.onchange = () => { App.setFund(sel.value); render(); };
    const toggle = (on) => document.body.classList.toggle('nav-open', on);
    document.getElementById('menuBtn').onclick = () => toggle(!document.body.classList.contains('nav-open'));
    document.getElementById('scrim').onclick = () => toggle(false);
    document.querySelectorAll('nav.side a').forEach((a) => a.addEventListener('click', () => toggle(false)));
    document.getElementById('userBox').onclick = switchUser;
  }

  /* Demo login: pick a user to act as (real deployment would use SSO) */
  function switchUser() {
    const cur = App.user();
    const m = UI.modal('Switch user (demo sign-in)', `<p class="muted" style="margin-top:0">In production users sign in via SSO; here you can act as any active user to test permissions. Every switch is written to the activity trail.</p>
      <table class="dt"><thead><tr><th>User</th><th>Permission</th><th>Funds</th><th></th></tr></thead><tbody>
      ${App.S.users.map((u) => `<tr><td><b>${esc(u.name)}</b><br><span class="muted">${esc(u.username)} · ${esc(u.title || '')}</span></td><td>${App.permBadge(u.permission)}${u.isAdmin ? ' ' + UI.badge('Admin', 'green') : ''}</td>
        <td>${u.fundAccess === 'ALL' ? 'All' : u.fundAccess.map((f) => esc((App.fund(f) || {}).code || f)).join(', ')}</td>
        <td>${u.status !== 'Active' ? UI.badge('Disabled', 'red') : u.id === cur.id ? UI.badge('Signed in', 'blue') : `<button class="btn sm primary" data-u="${u.id}">Sign in</button>`}</td></tr>`).join('')}
      </tbody></table>`);
    m.el.querySelectorAll('[data-u]').forEach((b) => b.onclick = () => {
      const prev = App.user();
      App.activity('LOGOUT', 'Session', prev.id, 'Signed out');
      App.S.ui.userId = b.dataset.u;
      const u = App.user(); u.lastLogin = new Date().toISOString();
      App.activity('LOGIN', 'Session', u.id, `Signed in (switched from ${prev.username})`);
      if (!App.canSeeFund(App.S.ui.fundId)) App.S.ui.fundId = (App.funds()[0] || {}).id;
      App.save(); m.close(); UI.toast(`Signed in as ${u.name}`); if (location.hash !== '#/home') location.hash = '#/home'; else render();
    });
  }

  function diff(before, after) {
    if (!before && !after) return [];
    const out = [];
    const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
    for (const k of keys) {
      if (['seq', 'createdAt', 'updatedAt', 'updatedBy', 'createdBy'].includes(k)) continue;
      const a = before ? before[k] : undefined, b = after ? after[k] : undefined;
      const sa = a == null || a === '' ? '' : typeof a === 'object' ? JSON.stringify(a) : String(a);
      const sb = b == null || b === '' ? '' : typeof b === 'object' ? JSON.stringify(b) : String(b);
      if (sa !== sb) out.push({ field: k, from: sa, to: sb });
    }
    return out;
  }
  App.diff = diff;

  function refreshCtx() {
    const sel = document.getElementById('ctxFund');
    sel.innerHTML = App.fundOptions().map((o) => `<option value="${o[0]}">${esc(o[1])}</option>`).join('');
    const fid = App.fundId();
    sel.value = fid;
    const f = App.fund(fid);
    document.getElementById('ctxFy').textContent = f ? `Current ${Engine.fyLabel(f, App.currentFy(f))} · Today ${UI.date(UI.today())}` : '';
    const u = App.user();
    document.getElementById('userAv').textContent = u.name.split(' ').map((x) => x[0]).join('').slice(0, 2).toUpperCase();
    document.getElementById('userName').textContent = u.name;
    document.getElementById('userPerm').innerHTML = App.permBadge(u.permission) + (u.isAdmin ? ' ' + UI.badge('Admin', 'green') : '');
    document.querySelectorAll('nav.side a[data-nav="/users"]').forEach((a) => a.style.display = App.can('ADMIN') ? '' : 'none');
  }

  let lastView = '';

  function render() {
    const { path, query } = UI.parseHash();
    if (query.fund && App.fund(query.fund) && App.S.ui.fundId !== query.fund) { App.S.ui.fundId = query.fund; App.save(); }
    refreshCtx();
    document.querySelectorAll('nav.side a').forEach((a) => a.classList.toggle('active', path === a.dataset.nav || path.startsWith(a.dataset.nav + '/')));
    const main = document.getElementById('main');
    for (const r of routes) {
      const m = path.match(r.re);
      if (m) {
        if (App.S.settings.logPageViews !== false && location.hash !== lastView) {
          lastView = location.hash;
          App.activity('PAGE_VIEW', 'Page', path, `Viewed ${path}`, query.fund);
        }
        if (r.need && !App.can(r.need, r.need === 'ADMIN' ? null : (query.fund || null))) { App.deny(main, r.need); main.scrollTop = 0; return; }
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
    const u = App.user(); u.lastLogin = new Date().toISOString();
    App.activity('LOGIN', 'Session', u.id, 'Signed in (session start)');
    window.addEventListener('hashchange', render);
    if (!location.hash) location.hash = '#/home'; else render();
  });
})(window);
