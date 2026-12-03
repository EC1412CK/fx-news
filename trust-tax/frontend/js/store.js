/*
 * Trust Tax — in-browser data store (localStorage) + demo seed data.
 * Mirrors the SQL schema in ../../db/schema.sql so the prototype can be swapped for an API later.
 * All identifiers / prices / CPI values below are SAMPLE data for the prototype.
 */
(function (g) {
  'use strict';
  const KEY = 'trust-tax.v2';
  const VERSION = 2;
  const AUDIT_CAP = 5000;

  const DEFAULT_SETTINGS = {
    reformDate: '2027-07-01',          // CGT reform start — discount replaced by indexation
    mvValuationDate: '2027-06-30',     // price used for market value method (MV at reform date)
    discountRates: { TRUST: 0.5, SUPER: 1 / 3, COMPANY: 0 },
    minTaxRate: 0.30,
    lossOrder: ['NON_DISCOUNT', 'INDEXED', 'DISCOUNT'],
    requireSoD: true,                  // approver must differ from submitter (maker-checker)
    logPageViews: true,                // record page views in the activity trail
  };

  function seed() {
    const S = {
      version: VERSION, settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      funds: [], financialYears: [], securities: [], positions: [], transactions: [], prices: [], cpi: [], taxResults: [], users: [], audit: [],
      counters: { FND: 0, SEC: 0, POS: 0, TXN: 0, TAX: 0, FY: 0, USR: 0, AUD: 0 }, ui: { fundId: '', userId: '' },
    };
    const id = (p, w) => p + String(++S.counters[p]).padStart(w || 4, '0');

    // ---- Funds ----
    const fund = (o) => { const f = Object.assign({ id: id('FND'), baseCcy: 'AUD', fyEndMonth: 6, status: 'Active', openingCfLoss: 0 }, o); S.funds.push(f); return f; };
    const F1 = fund({ code: 'SCGT', name: 'Southern Cross Growth Trust', vpmId: 'VPM-10021', investranId: 'INV-TR-0001', aladdinTicker: 'SCGT', entityType: 'UNIT_TRUST', inceptionDate: '2023-07-01', firstFy: 2024, openingCfLoss: 12500 });
    const F2 = fund({ code: 'HIAM', name: 'Harbour Income AMIT', vpmId: 'VPM-10034', investranId: 'INV-TR-0002', aladdinTicker: 'HIAM', entityType: 'AMIT', inceptionDate: '2023-07-01', firstFy: 2024 });
    const F3 = fund({ code: 'PCSF', name: 'Pacific Coast Super Fund', vpmId: 'VPM-10040', investranId: 'INV-SF-0001', aladdinTicker: 'PCSF', entityType: 'SUPER', inceptionDate: '2023-07-01', firstFy: 2024 });
    const F4 = fund({ code: 'RFDT', name: 'Reform Scenario Demo Trust', vpmId: 'VPM-19999', investranId: 'INV-TR-0999', aladdinTicker: 'RFDT', entityType: 'DISCRETIONARY', inceptionDate: '2023-07-01', firstFy: 2024 });

    // ---- Securities ----
    const sec = (o) => { const s = Object.assign({ id: id('SEC'), currency: 'AUD', exchange: 'ASX', status: 'Active', isAmit: false }, o); S.securities.push(s); return s; };
    const BHP = sec({ name: 'BHP Group Ltd', ticker: 'BHP', vpmId: 'VPM-S-2001', investranId: 'INV-SEC-2001', bcusip: 'BRSA1B2C3', isin: 'AU000000BHP4', assetClass: 'Equity', secType: 'Ordinary Share' });
    const CSL = sec({ name: 'CSL Ltd', ticker: 'CSL', vpmId: 'VPM-S-2002', investranId: 'INV-SEC-2002', bcusip: 'BRSD4E5F6', isin: 'AU000000CSL8', assetClass: 'Equity', secType: 'Ordinary Share' });
    const WBC = sec({ name: 'Westpac Banking Corp', ticker: 'WBC', vpmId: 'VPM-S-2003', investranId: 'INV-SEC-2003', bcusip: 'BRSG7H8J9', isin: 'AU000000WBC1', assetClass: 'Equity', secType: 'Ordinary Share' });
    const VAS = sec({ name: 'Vanguard Australian Shares Index ETF', ticker: 'VAS', vpmId: 'VPM-S-3001', investranId: 'INV-SEC-3001', bcusip: 'BRSK1L2M3', isin: 'AU000000VAS1', assetClass: 'Fund', secType: 'ETF Unit', isAmit: true });
    const MQG = sec({ name: 'Macquarie Group Ltd', ticker: 'MQG', vpmId: 'VPM-S-2004', investranId: 'INV-SEC-2004', bcusip: 'BRSN4P5Q6', isin: 'AU000000MQG1', assetClass: 'Equity', secType: 'Ordinary Share' });
    const IOZ = sec({ name: 'iShares Core S&P/ASX 200 ETF', ticker: 'IOZ', vpmId: 'VPM-S-3002', investranId: 'INV-SEC-3002', bcusip: 'BRSR7S8T9', isin: 'AU000000IOZ4', assetClass: 'Fund', secType: 'ETF Unit', isAmit: true });
    const TLS = sec({ name: 'Telstra Group Ltd', ticker: 'TLS', vpmId: 'VPM-S-2005', investranId: 'INV-SEC-2005', bcusip: 'BRSU1V2W3', isin: 'AU000000TLS2', assetClass: 'Equity', secType: 'Ordinary Share' });

    // ---- Prices (sample) ----
    const dates = ['2023-06-30', '2023-12-29', '2024-06-28', '2024-12-31', '2025-06-30', '2025-12-31', '2026-06-30', '2026-11-30'];
    const px = {
      [BHP.id]: [44.8, 50.1, 42.8, 39.9, 36.9, 41.5, 43.2, 42.6],
      [CSL.id]: [277, 286, 295, 281, 240, 250, 232, 228],
      [WBC.id]: [21.7, 28.6, 27.2, 32.3, 34.0, 37.5, 36.8, 38.2],
      [VAS.id]: [89.0, 95.2, 97.1, 100.6, 104.5, 107.0, 109.2, 110.4],
      [MQG.id]: [177, 183, 205, 221, 208, 220, 230, 226],
      [IOZ.id]: [29.5, 31.6, 32.1, 33.4, 34.9, 35.6, 36.2, 36.9],
      [TLS.id]: [4.30, 4.00, 3.62, 4.01, 4.60, 4.85, 4.95, 5.02],
    };
    for (const sid in px) px[sid].forEach((p, i) => S.prices.push({ securityId: sid, date: dates[i], price: p, source: 'Manual' }));
    // forward scenario prices for the reform demo
    const scen = { [TLS.id]: [5.20, 5.35, 5.50], [MQG.id]: [238, 242, 246], [WBC.id]: [39.5, 40.1, 41.2] };
    ['2027-06-30', '2027-12-31', '2028-06-30'].forEach((d, i) => { for (const sid in scen) S.prices.push({ securityId: sid, date: d, price: scen[sid][i], source: 'Scenario' }); });

    // ---- CPI (sample — ABS 6401.0 All groups, weighted avg 8 capitals; replace with official) ----
    let idx = 132.6, y = 2023, q = 1;
    while (y < 2029 || (y === 2029 && q <= 2)) {
      const m = q * 3, end = `${y}-${String(m).padStart(2, '0')}-${m === 6 || m === 9 ? 30 : 31}`;
      const projected = end > '2026-09-30';
      S.cpi.push({ quarter: `${y}-Q${q}`, periodEnd: end, index: Math.round(idx * 10) / 10, status: projected ? 'Projected' : 'Published' });
      idx *= projected ? 1.0075 : 1.0085;
      q++; if (q > 4) { q = 1; y++; }
    }

    // ---- Positions ----
    const pos = (f, s, open) => {
      const p = { id: id('POS'), fundId: f.id, securityId: s.id, name: `${f.code} - ${s.ticker}`, vpmId: `VPM-P-${f.code}-${s.ticker}`, investranId: `INV-POS-${f.code}-${s.ticker}`, openDate: open, status: 'Open' };
      S.positions.push(p); return p;
    };
    const P = {
      f1bhp: pos(F1, BHP, '2023-08-15'), f1csl: pos(F1, CSL, '2023-11-20'), f1vas: pos(F1, VAS, '2024-03-05'), f1wbc: pos(F1, WBC, '2024-09-10'), f1mqg: pos(F1, MQG, '2025-08-14'),
      f2ioz: pos(F2, IOZ, '2023-09-01'), f2vas: pos(F2, VAS, '2024-04-02'), f2tls: pos(F2, TLS, '2024-07-15'),
      f3csl: pos(F3, CSL, '2024-01-10'), f3bhp: pos(F3, BHP, '2023-10-03'),
      f4tls: pos(F4, TLS, '2024-01-15'), f4mqg: pos(F4, MQG, '2025-03-10'), f4wbc: pos(F4, WBC, '2027-03-01'),
    };

    // ---- Transactions ----
    const tx = (p, type, date, o) => {
      const t = Object.assign({ id: id('TXN', 6), seq: S.counters.TXN, fundId: p.fundId, positionId: p.id, type, tradeDate: date, settleDate: date, units: null, price: null, fees: 0, amount: null, reference: '', comments: '', status: 'Posted', createdAt: date + 'T09:00:00Z' }, o);
      S.transactions.push(t); return t;
    };
    // F1 Southern Cross Growth Trust
    tx(P.f1bhp, 'PURCHASE', '2023-08-15', { units: 5000, price: 44.10, fees: 110 });
    tx(P.f1csl, 'PURCHASE', '2023-11-20', { units: 800, price: 265.00, fees: 212 });
    tx(P.f1bhp, 'PURCHASE', '2024-02-12', { units: 3000, price: 45.80, fees: 70 });
    tx(P.f1vas, 'PURCHASE', '2024-03-05', { units: 10000, price: 92.40, fees: 230 });
    tx(P.f1vas, 'AMIT_CB_INCREASE', '2024-06-30', { amount: 1850, reference: 'AMMA FY24' });
    tx(P.f1wbc, 'PURCHASE', '2024-09-10', { units: 6000, price: 30.10, fees: 90 });
    tx(P.f1bhp, 'SALE', '2025-03-18', { units: 4000, price: 39.50, fees: 90, allocMethod: 'FIFO' });
    tx(P.f1csl, 'SALE', '2025-05-20', { units: 300, price: 300.00, fees: 45, allocMethod: 'FIFO' });
    tx(P.f1vas, 'AMIT_CB_DECREASE', '2025-06-30', { amount: 2400, reference: 'AMMA FY25' });
    tx(P.f1mqg, 'PURCHASE', '2025-08-14', { units: 1000, price: 215.00, fees: 160 });
    tx(P.f1wbc, 'SALE', '2025-10-02', { units: 2000, price: 37.20, fees: 60, allocMethod: 'FIFO' });
    tx(P.f1mqg, 'SALE', '2026-02-20', { units: 400, price: 225.00, fees: 65, allocMethod: 'FIFO' });
    tx(P.f1wbc, 'RETURN_OF_CAPITAL', '2026-03-01', { amount: 600, reference: 'WBC capital return 0.15/sh' });
    tx(P.f1vas, 'AMIT_CB_INCREASE', '2026-06-30', { amount: 2100, reference: 'AMMA FY26' });
    tx(P.f1bhp, 'PURCHASE', '2026-08-20', { units: 2000, price: 41.00, fees: 60 });
    tx(P.f1csl, 'SALE', '2026-11-10', { units: 200, price: 230.00, fees: 35, allocMethod: 'FIFO' });
    // F2 Harbour Income AMIT (excluded from reform)
    tx(P.f2ioz, 'PURCHASE', '2023-09-01', { units: 20000, price: 30.10, fees: 300 });
    tx(P.f2vas, 'PURCHASE', '2024-04-02', { units: 5000, price: 93.00, fees: 230 });
    tx(P.f2ioz, 'AMIT_CB_DECREASE', '2024-06-30', { amount: 3200, reference: 'AMMA FY24' });
    tx(P.f2tls, 'PURCHASE', '2024-07-15', { units: 30000, price: 3.80, fees: 115 });
    tx(P.f2vas, 'AMIT_CB_INCREASE', '2025-06-30', { amount: 900, reference: 'AMMA FY25' });
    tx(P.f2tls, 'SALE', '2025-09-01', { units: 10000, price: 4.75, fees: 50, allocMethod: 'FIFO' });
    // F3 Pacific Coast Super Fund (1/3 discount)
    tx(P.f3bhp, 'PURCHASE', '2023-10-03', { units: 2000, price: 46.00, fees: 90 });
    tx(P.f3csl, 'PURCHASE', '2024-01-10', { units: 300, price: 270.00, fees: 80 });
    tx(P.f3csl, 'SALE', '2025-04-01', { units: 100, price: 300.00, fees: 30, allocMethod: 'FIFO' });
    // F4 Reform scenario (future dated — illustrates the market value method)
    tx(P.f4tls, 'PURCHASE', '2024-01-15', { units: 50000, price: 3.95, fees: 200 });
    tx(P.f4mqg, 'PURCHASE', '2025-03-10', { units: 500, price: 210.00, fees: 105 });
    tx(P.f4wbc, 'PURCHASE', '2027-03-01', { units: 3000, price: 38.00, fees: 115 });
    tx(P.f4tls, 'SALE', '2027-10-15', { units: 20000, price: 5.40, fees: 110, allocMethod: 'FIFO', comments: 'Scenario: pre/post reform split' });
    tx(P.f4wbc, 'SALE', '2028-02-10', { units: 3000, price: 41.00, fees: 120, allocMethod: 'FIFO', comments: 'Scenario: held < 12 months' });
    tx(P.f4mqg, 'SALE', '2028-08-20', { units: 500, price: 250.00, fees: 125, allocMethod: 'FIFO', comments: 'Scenario: indexed gain' });

    // ---- Financial years ----
    for (const f of S.funds) {
      const last = f.id === F4.id ? 2029 : 2027;
      for (let fy = f.firstFy; fy <= last; fy++) addFinancialYear(S, f, fy);
    }

    // ---- Users (permission levels: VIEW < EDIT < APPROVE; isAdmin = user administration) ----
    S.users = [
      { id: 'USR001', username: 'm.wong', name: 'Mia Wong', email: 'm.wong@example.com', title: 'Head of Fund Tax', permission: 'APPROVE', isAdmin: true, fundAccess: 'ALL', status: 'Active' },
      { id: 'USR002', username: 'j.chen', name: 'James Chen', email: 'j.chen@example.com', title: 'Tax Accountant', permission: 'EDIT', isAdmin: false, fundAccess: 'ALL', status: 'Active' },
      { id: 'USR003', username: 'p.shah', name: 'Priya Shah', email: 'p.shah@example.com', title: 'Fund Accountant', permission: 'EDIT', isAdmin: false, fundAccess: [F1.id, F4.id], status: 'Active' },
      { id: 'USR004', username: 'd.kelly', name: 'Daniel Kelly', email: 'd.kelly@example.com', title: 'Tax Manager', permission: 'APPROVE', isAdmin: false, fundAccess: 'ALL', status: 'Active' },
      { id: 'USR005', username: 't.nguyen', name: 'Tom Nguyen', email: 't.nguyen@example.com', title: 'Portfolio Analyst', permission: 'VIEW', isAdmin: false, fundAccess: 'ALL', status: 'Active' },
      { id: 'USR006', username: 'ext.audit', name: 'External Auditor', email: 'audit@example.com', title: 'Auditor (read-only)', permission: 'VIEW', isAdmin: false, fundAccess: [F1.id, F2.id], status: 'Disabled' },
    ];
    S.users.forEach((u) => { u.createdAt = '2023-07-01T00:00:00Z'; u.createdBy = 'system'; });
    S.counters.USR = S.users.length;
    S.ui.userId = 'USR001';

    // ---- Seed audit trail: creation of seed records by j.chen ----
    // scenario (future-dated) records are stamped as entered shortly before "now"
    let fut = 0;
    const clamp = (ts) => ts > '2026-11-30' ? new Date(Date.parse('2026-11-30T22:00:00Z') + (fut++) * 60000).toISOString() : ts;
    const seedAudit = (ts, user, action, entityType, entityId, fundId, summary, category) =>
      S.audit.push({ id: 'AUD' + String(++S.counters.AUD).padStart(7, '0'), ts: clamp(ts), userId: user.id, userName: user.name, category: category || 'DATA', action, entityType, entityId, fundId: fundId || null, summary, changes: [] });
    const [mia, james, , dan] = S.users;
    S.users.forEach((u) => seedAudit('2023-07-01T00:00:00Z', mia, 'CREATE', 'User', u.id, null, `User ${u.username} created with ${u.permission} permission`));
    S.funds.forEach((f) => seedAudit(f.inceptionDate + 'T09:00:00Z', james, 'CREATE', 'Fund', f.id, f.id, `Fund ${f.code} — ${f.name} created`));
    S.securities.forEach((x) => seedAudit('2023-07-03T09:00:00Z', james, 'CREATE', 'Security', x.id, null, `Security ${x.ticker} — ${x.name} created`));
    S.positions.forEach((p) => seedAudit(p.openDate + 'T08:30:00Z', james, 'CREATE', 'Position', p.id, p.fundId, `Position ${p.name} created`));
    S.transactions.forEach((t) => { t.createdBy = james.username; t.createdAt = clamp(t.createdAt); seedAudit(t.createdAt, james, 'CREATE', 'Transaction', t.id, t.fundId, `${t.type} ${t.units != null ? t.units + ' units' : t.amount != null ? t.amount : ''} on ${t.tradeDate}`); });

    // ---- Confirmed tax years (maker: j.chen, checker: d.kelly) ----
    S.ui.fundId = F1.id;
    const approveSeed = (f, fy) => {
      const end = Engine.fyRange(f, fy).end;
      const subTs = clamp(new Date(Date.parse(end) + 40 * 86400000).toISOString());
      const appTs = clamp(new Date(Date.parse(end) + 45 * 86400000).toISOString());
      submitFY(S, f.id, fy, james, subTs);
      approveFY(S, f.id, fy, dan, appTs);
      seedAudit(subTs, james, 'SUBMIT', 'TaxCalculation', `${f.id}/${fy}`, f.id, `${Engine.fyLabel(f, fy)} submitted for approval`);
      seedAudit(appTs, dan, 'APPROVE_LOCK', 'TaxCalculation', `${f.id}/${fy}`, f.id, `${Engine.fyLabel(f, fy)} approved and locked`);
    };
    for (const f of [F1, F2, F3]) for (const fy of [2024, 2025]) approveSeed(f, fy);
    for (const fy of [2024, 2025, 2026, 2027]) approveSeed(F4, fy);
    seedAudit('2026-12-01T22:14:00Z', james, 'LOGIN', 'Session', james.id, null, 'Signed in', 'ACTIVITY');
    seedAudit('2026-12-01T22:20:00Z', S.users[4], 'LOGIN', 'Session', S.users[4].id, null, 'Signed in', 'ACTIVITY');
    seedAudit('2026-12-01T22:21:00Z', S.users[4], 'ACCESS_DENIED', 'Page', '/transactions/new', F1.id, 'Attempted to create a transaction without EDIT permission', 'ACTIVITY');
    S.audit.sort((a, b) => a.ts.localeCompare(b.ts));
    S.audit.forEach((a, i) => { a.id = 'AUD' + String(i + 1).padStart(7, '0'); });
    return S;
  }

  function addFinancialYear(S, f, fy) {
    if (S.financialYears.some((x) => x.fundId === f.id && x.fy === fy)) return null;
    const { start, end } = Engine.fyRange(f, fy);
    const row = { id: 'FY' + String(++S.counters.FY).padStart(5, '0'), fundId: f.id, fy, label: Engine.fyLabel(f, fy), startDate: start, endDate: end, status: 'Open' };
    S.financialYears.push(row);
    return row;
  }

  const setFyStatus = (S, fundId, fy, status) => { const r = S.financialYears.find((x) => x.fundId === fundId && x.fy === fy); if (r) r.status = status; };

  /* Maker: snapshot the calculation and submit it for approval (FY locked while pending) */
  function submitFY(S, fundId, fy, user, ts) {
    const res = Engine.computeFY(S, fundId, fy);
    const row = Object.assign(JSON.parse(JSON.stringify(res)), {
      id: 'TAX' + String(++S.counters.TAX).padStart(5, '0'), status: 'Pending Approval',
      submittedAt: ts || new Date().toISOString(), submittedBy: user.username, submittedById: user.id,
    });
    S.taxResults = S.taxResults.filter((r) => !(r.fundId === fundId && r.fy === fy));
    S.taxResults.push(row);
    setFyStatus(S, fundId, fy, 'Pending Approval');
    return row;
  }
  /* Checker: approve the submitted snapshot and lock the year */
  function approveFY(S, fundId, fy, user, ts) {
    const row = S.taxResults.find((r) => r.fundId === fundId && r.fy === fy && r.status === 'Pending Approval');
    if (!row) throw new Error('Nothing pending approval');
    Object.assign(row, { status: 'Confirmed', confirmedAt: ts || new Date().toISOString(), confirmedBy: user.username, confirmedById: user.id });
    setFyStatus(S, fundId, fy, 'Confirmed');
    return row;
  }
  function rejectFY(S, fundId, fy) {
    S.taxResults = S.taxResults.filter((r) => !(r.fundId === fundId && r.fy === fy && r.status === 'Pending Approval'));
    setFyStatus(S, fundId, fy, 'Open');
  }
  function reopenFY(S, fundId, fy) {
    S.taxResults = S.taxResults.filter((r) => !(r.fundId === fundId && r.fy === fy));
    setFyStatus(S, fundId, fy, 'Open');
  }

  /* A date is locked if its FY (or any later FY) is confirmed or pending approval */
  function isLocked(S, fundId, date) {
    const f = S.funds.find((x) => x.id === fundId);
    if (!f) return false;
    const fy = Engine.fyOf(f, date);
    return S.taxResults.some((r) => r.fundId === fundId && r.fy >= fy);
  }

  /* localStorage when available; in-memory fallback (e.g. sandboxed previews) */
  let memory = null;
  function load() {
    try { const raw = localStorage.getItem(KEY); if (raw) { const S = JSON.parse(raw); if (S.version === VERSION) return S; } } catch (e) { /* storage unavailable */ }
    if (memory) return memory;
    const S = seed(); save(S); return S;
  }
  function save(S) {
    memory = S;
    if (S.audit && S.audit.length > AUDIT_CAP) S.audit.splice(0, S.audit.length - AUDIT_CAP);
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage unavailable */ }
  }
  function reset() { memory = null; try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } return load(); }
  function nextId(S, p, w) { S.counters[p] = (S.counters[p] || 0) + 1; return p + String(S.counters[p]).padStart(w || 4, '0'); }

  g.Store = { KEY, DEFAULT_SETTINGS, seed, load, save, reset, nextId, addFinancialYear, submitFY, approveFY, rejectFY, reopenFY, isLocked };
})(typeof window !== 'undefined' ? window : globalThis);
