/* Trust Tax — administration: User Admin (permissions) and Audit Trail */
(function () {
  'use strict';
  const { esc, date, badge, pageHead, table, field, readForm, toast, qs } = UI;

  const PERMS = [
    ['VIEW', 'View', 'Read-only access to all pages for the funds assigned. Can export reports. Cannot create, edit or delete anything.'],
    ['EDIT', 'Edit', 'Everything in View, plus create / edit funds, securities, positions, transactions, disposals, market values and CPI. Can submit a tax year for approval.'],
    ['APPROVE', 'Approval & Lock', 'Everything in Edit, plus approve & lock (or reject) submitted tax years, reopen locked years, and change tax settings. Cannot approve own submission when segregation of duties is on.'],
  ];
  const MATRIX = [
    ['View funds, positions, holdings, CGT results, tax history', 1, 1, 1],
    ['Export CSV', 1, 1, 1],
    ['Create / edit funds, securities, positions', 0, 1, 1],
    ['Post / edit / delete transactions & disposals', 0, 1, 1],
    ['Enter market values & CPI', 0, 1, 1],
    ['Submit tax year for approval', 0, 1, 1],
    ['Approve & lock / reject tax year', 0, 0, 1],
    ['Reopen a locked tax year', 0, 0, 1],
    ['Change tax settings', 0, 0, 1],
  ];
  const fundAccessText = (u) => u.fundAccess === 'ALL' ? 'All funds' : u.fundAccess.map((f) => (App.fund(f) || {}).code || f).join(', ');
  const dt = (iso) => iso ? `${date(iso)} <span class="muted">${new Date(iso).toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' })}</span>` : '—';

  /* ======================= USER ADMIN ======================= */
  App.route(/^\/users$/, (main) => {
    const S = App.S;
    main.innerHTML = pageHead({ crumbs: [['Administration'], ['User Admin']], title: 'User Admin', sub: 'Users, permission levels and fund access',
      actions: `<a class="btn" href="#/audit?type=User">User change history</a><a class="btn primary" href="#/users/new">+ New User</a>` }) + `
    <div class="panel" id="t"></div>
    <div class="panel"><div class="hd">Permission levels</div><div class="bd flush tbl-wrap"><table class="dt"><thead><tr><th>Capability</th>${PERMS.map((p) => `<th style="text-align:center">${App.permBadge(p[0])}</th>`).join('')}</tr></thead><tbody>
      ${MATRIX.map((m) => `<tr><td class="wrap">${esc(m[0])}</td>${m.slice(1).map((x) => `<td style="text-align:center">${x ? '<span class="pos">✔</span>' : '<span class="muted">—</span>'}</td>`).join('')}</tr>`).join('')}
      <tr class="sub"><td class="wrap" colspan="4"><b>User administrator</b> is a separate flag (any level) that grants access to this page. Fund access limits which funds a user can see and act on.</td></tr>
    </tbody></table></div></div>`;
    table(main.querySelector('#t'), {
      rows: S.users, href: (u) => `/users/${u.id}`,
      columns: [
        { key: 'id', label: 'User ID', fmt: (u) => `<span class="mono">${u.id}</span>` },
        { key: 'name', label: 'Name', fmt: (u) => `<b>${esc(u.name)}</b>${u.id === App.user().id ? ' ' + badge('you', 'blue') : ''}` },
        { key: 'username', label: 'Username' }, { key: 'email', label: 'Email' }, { key: 'title', label: 'Title' },
        { key: 'permission', label: 'Permission', sort: (u) => App.LEVEL[u.permission], fmt: (u) => App.permBadge(u.permission) },
        { key: 'isAdmin', label: 'User admin', fmt: (u) => u.isAdmin ? badge('Admin', 'green') : '' },
        { label: 'Fund access', sort: fundAccessText, text: fundAccessText, fmt: (u) => esc(fundAccessText(u)) },
        { key: 'status', label: 'Status', fmt: (u) => badge(u.status, u.status === 'Active' ? 'green' : 'red') },
        { key: 'lastLogin', label: 'Last sign-in', fmt: (u) => dt(u.lastLogin) },
      ],
    });
  }, 'ADMIN');

  function userForm(main, u) {
    const S = App.S, isNew = !u;
    u = u || { permission: 'VIEW', isAdmin: false, fundAccess: 'ALL', status: 'Active' };
    const sel = u.fundAccess === 'ALL' ? [] : u.fundAccess;
    main.innerHTML = pageHead({ crumbs: [['Administration'], ['User Admin', '#/users'], [isNew ? 'New' : u.username]], title: isNew ? 'Create User' : `Edit User — ${u.name}`,
      actions: isNew ? '' : App.historyLink('User', u.id) }) + `
    <form class="panel" id="frm"><div class="bd"><div class="form cols3">
      <div class="form-section">Identity</div>
      ${field({ name: 'id', label: 'User ID', value: u.id || '(auto)', readonly: true })}
      ${field({ name: 'username', label: 'Username', value: u.username, required: true, readonly: !isNew })}
      ${field({ name: 'name', label: 'Full name', value: u.name, required: true })}
      ${field({ name: 'email', label: 'Email', type: 'email', value: u.email, required: true })}
      ${field({ name: 'title', label: 'Job title', value: u.title })}
      ${field({ name: 'status', label: 'Status', type: 'select', blank: false, value: u.status, options: [['Active', 'Active'], ['Disabled', 'Disabled']] })}
      <div class="form-section">Permission level</div>
      <div class="f full"><div class="perm-cards">${PERMS.map((p) => `<label class="perm-card"><input type="radio" name="permission" value="${p[0]}" ${u.permission === p[0] ? 'checked' : ''}><div><b>${esc(p[1])}</b><small>${esc(p[2])}</small></div></label>`).join('')}</div></div>
      ${field({ name: 'isAdmin', label: 'User administrator — can manage users and permissions', type: 'checkbox', value: u.isAdmin, span: 'full' })}
      <div class="form-section">Fund access</div>
      <div class="f full"><label class="chk"><input type="radio" name="scope" value="ALL" ${u.fundAccess === 'ALL' ? 'checked' : ''}> All funds (including funds created later)</label>
        <label class="chk"><input type="radio" name="scope" value="SEL" ${u.fundAccess !== 'ALL' ? 'checked' : ''}> Selected funds only:</label>
        <div class="fund-checks">${S.funds.map((f) => `<label class="chk"><input type="checkbox" name="fund_${f.id}" ${sel.includes(f.id) ? 'checked' : ''}> ${esc(f.code)} — ${esc(f.name)}</label>`).join('')}</div></div>
    </div></div>
    <div class="form-actions"><a class="btn" href="#/users">Cancel</a><button class="btn primary">${isNew ? 'Create User' : 'Save Changes'}</button></div></form>`;
    const frm = main.querySelector('#frm');
    const sync = () => frm.querySelectorAll('.fund-checks input').forEach((i) => i.disabled = frm.scope.value === 'ALL');
    frm.querySelectorAll('input[name=scope]').forEach((r) => r.onchange = sync); sync();
    frm.onsubmit = (e) => {
      e.preventDefault();
      const v = readForm(frm);
      const access = v.scope === 'ALL' ? 'ALL' : S.funds.filter((f) => v['fund_' + f.id]).map((f) => f.id);
      if (access !== 'ALL' && !access.length) return toast('Select at least one fund, or choose All funds', true);
      const data = { username: isNew ? v.username : u.username, name: v.name, email: v.email, title: v.title, status: v.status,
        permission: frm.querySelector('input[name=permission]:checked').value, isAdmin: v.isAdmin, fundAccess: access };
      if (isNew && S.users.some((x) => x.username.toLowerCase() === data.username.toLowerCase())) return toast('Username already exists', true);
      if (S.users.some((x) => x.id !== u.id && x.email.toLowerCase() === data.email.toLowerCase())) return toast('Email already used by another user', true);
      const me = App.user();
      if (!isNew && u.id === me.id && (!data.isAdmin || data.status !== 'Active')) return toast('You cannot remove your own admin rights or disable yourself', true);
      const otherAdmins = S.users.filter((x) => x.id !== u.id && x.isAdmin && x.status === 'Active').length;
      if (!otherAdmins && (!data.isAdmin || data.status !== 'Active')) return toast('At least one active user administrator is required', true);
      const before = isNew ? null : JSON.parse(JSON.stringify(u));
      let target;
      if (isNew) { target = Object.assign({ id: Store.nextId(S, 'USR', 3), createdAt: new Date().toISOString(), createdBy: me.username }, data); S.users.push(target); }
      else { target = Object.assign(u, data); }
      const permChanged = before && (before.permission !== target.permission || before.isAdmin !== target.isAdmin || JSON.stringify(before.fundAccess) !== JSON.stringify(target.fundAccess) || before.status !== target.status);
      App.audit(isNew ? 'CREATE' : permChanged ? 'PERMISSION_CHANGE' : 'UPDATE', 'User', target.id,
        isNew ? `User ${target.username} created with ${App.PERM_LABEL[target.permission]} permission (${fundAccessText(target)})`
          : permChanged ? `Permissions for ${target.username} changed: ${App.PERM_LABEL[before.permission]} → ${App.PERM_LABEL[target.permission]}${before.isAdmin !== target.isAdmin ? `, admin ${before.isAdmin ? 'removed' : 'granted'}` : ''}${before.status !== target.status ? `, ${target.status}` : ''}`
          : `User ${target.username} updated`, { before, after: target });
      toast('User saved'); location.hash = '#/users';
    };
  }
  App.route(/^\/users\/new$/, (main) => userForm(main, null), 'ADMIN');
  App.route(/^\/users\/([^/]+)$/, (main, [id]) => { const u = App.userById(id); return u ? userForm(main, u) : (main.innerHTML = '<div class="empty">User not found</div>'); }, 'ADMIN');

  /* ======================= AUDIT TRAIL ======================= */
  const ACTION_COLOR = { CREATE: 'green', UPDATE: 'blue', DELETE: 'red', SUBMIT: 'amber', APPROVE_LOCK: 'purple', REJECT: 'red', WITHDRAW: 'amber', REOPEN: 'red',
    PERMISSION_CHANGE: 'purple', LOGIN: 'green', LOGOUT: '', PAGE_VIEW: '', EXPORT: 'blue', ACCESS_DENIED: 'red' };
  const entityLink = (a) => {
    const id = a.entityId;
    if (a.entityType === 'Fund' && App.fund(id)) return `<a href="#/funds/${id}">${esc(id)}</a>`;
    if (a.entityType === 'Position' && App.pos(id)) return `<a href="#/positions/${id}">${esc(id)}</a>`;
    if (a.entityType === 'Security' && App.sec(id)) return `<a href="#/securities/${id}">${esc(id)}</a>`;
    if (a.entityType === 'Transaction' && App.S.transactions.some((t) => t.id === id)) return `<a href="#/transactions/${id}">${esc(id)}</a>`;
    if (a.entityType === 'User' && App.userById(id) && App.can('ADMIN')) return `<a href="#/users/${id}">${esc(id)}</a>`;
    if (a.entityType === 'TaxCalculation' && id) { const [f, fy] = id.split('/'); return `<a href="#/cgt?fund=${f}&fy=${fy}">${esc(id)}</a>`; }
    return `<span class="mono">${esc(id || '')}</span>`;
  };

  App.route(/^\/audit$/, (main, _, q) => {
    const S = App.S, me = App.user();
    const seeAllActivity = App.can('ADMIN') || App.can('APPROVE');
    const st = { cat: q.cat || 'ALL', user: q.user || '', action: q.action || '', type: q.type || '', fund: q.afund || '', from: q.from || '', to: q.to || '', entity: q.entity || '' };
    const visible = S.audit.filter((a) => (!a.fundId || App.canSeeFund(a.fundId)) && (a.category === 'DATA' || seeAllActivity || a.userId === me.id));
    const opts = (k) => [...new Set(visible.map((a) => a[k]).filter(Boolean))].sort();
    const draw = () => {
      const rows = visible.filter((a) => (st.cat === 'ALL' || a.category === st.cat) && (!st.user || a.userId === st.user) && (!st.action || a.action === st.action)
        && (!st.type || a.entityType === st.type) && (!st.fund || a.fundId === st.fund) && (!st.entity || a.entityId === st.entity)
        && (!st.from || a.ts.slice(0, 10) >= st.from) && (!st.to || a.ts.slice(0, 10) <= st.to)).sort((a, b) => b.ts.localeCompare(a.ts) || b.id.localeCompare(a.id));
      const sel = (id, k, list, lbl) => `<select id="${id}"><option value="">All</option>${list.map((x) => `<option value="${esc(x[0])}" ${st[k] === x[0] ? 'selected' : ''}>${esc(x[1])}</option>`).join('')}</select>`;
      main.innerHTML = pageHead({ crumbs: [['Administration'], ['Audit Trail']], title: 'Audit Trail',
        sub: `Immutable log of data changes and user activity${seeAllActivity ? '' : ' — you can see data changes and your own activity'}`,
        actions: `<button class="btn" id="csv">Export CSV</button>` }) + `
      <div class="tabs">${[['ALL', 'All events'], ['DATA', 'Data changes'], ['ACTIVITY', 'User activity']].map(([k, l]) => `<a href="#" data-cat="${k}" class="${st.cat === k ? 'on' : ''}">${l} <span class="muted">(${visible.filter((a) => k === 'ALL' || a.category === k).length})</span></a>`).join('')}</div>
      ${st.entity ? `<div class="alert">Showing history for <b>${esc(st.type)} ${esc(st.entity)}</b> — <a href="#/audit">clear</a></div>` : ''}
      <div class="panel"><div class="toolbar">
        <label>User${sel('fUser', 'user', S.users.map((u) => [u.id, `${u.name} (${u.username})`]))}</label>
        <label>Action${sel('fAction', 'action', opts('action').map((x) => [x, x]))}</label>
        <label>Record type${sel('fType', 'type', opts('entityType').map((x) => [x, x]))}</label>
        <label>Fund${sel('fFund', 'fund', App.funds().map((f) => [f.id, f.code]))}</label>
        <label>From<input type="date" id="fFrom" value="${st.from}"></label><label>To<input type="date" id="fTo" value="${st.to}"></label>
      </div><div id="t"></div></div>`;
      main.querySelectorAll('[data-cat]').forEach((a) => a.onclick = (e) => { e.preventDefault(); st.cat = a.dataset.cat; draw(); });
      [['fUser', 'user'], ['fAction', 'action'], ['fType', 'type'], ['fFund', 'fund'], ['fFrom', 'from'], ['fTo', 'to']].forEach(([id, k]) => main.querySelector('#' + id).onchange = (e) => { st[k] = e.target.value; draw(); });
      table(main.querySelector('#t'), {
        rows, empty: 'No audit events match the filters.',
        rowClass: () => 'click',
        columns: [
          { key: 'ts', label: 'Timestamp', fmt: (a) => dt(a.ts) },
          { key: 'userName', label: 'User' },
          { key: 'category', label: 'Type', fmt: (a) => badge(a.category === 'DATA' ? 'Data' : 'Activity', a.category === 'DATA' ? 'blue' : '') },
          { key: 'action', label: 'Action', fmt: (a) => badge(a.action, ACTION_COLOR[a.action]) },
          { key: 'entityType', label: 'Record' },
          { key: 'entityId', label: 'Record ID', fmt: entityLink },
          { key: 'fundId', label: 'Fund', fmt: (a) => a.fundId ? esc((App.fund(a.fundId) || {}).code || a.fundId) : '' },
          { key: 'summary', label: 'Summary', cls: 'wrap' },
          { label: 'Fields', r: true, sort: (a) => a.changes.length, fmt: (a) => a.changes.length || '' },
        ],
        after: (el, rs) => el.querySelectorAll('tbody tr').forEach((tr) => tr.onclick = (e) => { if (e.target.closest('a')) return; showEvent(rs[Number(tr.dataset.ri)]); }),
      });
      main.querySelector('#csv').onclick = () => {
        const head = ['id', 'timestamp', 'user', 'category', 'action', 'recordType', 'recordId', 'fund', 'summary', 'changes'];
        const csv = [head, ...rows.map((a) => [a.id, a.ts, a.userName, a.category, a.action, a.entityType, a.entityId, a.fundId, a.summary, a.changes.map((c) => `${c.field}: ${c.from} → ${c.to}`).join('; ')])]
          .map((x) => x.map((v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`).join(',')).join('\n');
        UI.download(csv, `audit_trail_${UI.today()}.csv`);
        App.activity('EXPORT', 'AuditTrail', null, `Exported ${rows.length} audit events`);
      };
    };
    draw();
  });

  function showEvent(a) {
    UI.modal(`Audit event ${a.id}`, `<dl class="kv">
      <dt>Timestamp</dt><dd>${dt(a.ts)} <span class="muted mono">${esc(a.ts)}</span></dd><dt>User</dt><dd>${esc(a.userName)} <span class="muted">${esc(a.userId)}</span></dd>
      <dt>Type / action</dt><dd>${esc(a.category)} · ${badge(a.action, ACTION_COLOR[a.action])}</dd><dt>Record</dt><dd>${esc(a.entityType)} ${entityLink(a)}</dd>
      ${a.fundId ? `<dt>Fund</dt><dd>${App.fundLink(a.fundId)}</dd>` : ''}<dt>Summary</dt><dd>${esc(a.summary)}</dd></dl>
      ${a.changes.length ? `<h4 style="margin:16px 0 6px">Field changes</h4><div class="tbl-wrap"><table class="dt"><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead><tbody>
        ${a.changes.map((c) => `<tr><td><b>${esc(c.field)}</b></td><td class="wrap neg">${esc(c.from) || '<span class="muted">(empty)</span>'}</td><td class="wrap pos">${esc(c.to) || '<span class="muted">(empty)</span>'}</td></tr>`).join('')}</tbody></table></div>` : ''}`);
  }
})();
