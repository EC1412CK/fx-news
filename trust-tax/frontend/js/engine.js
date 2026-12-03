/*
 * Trust Tax — CGT engine (pure functions, no DOM).
 *
 * Replays a fund's transactions in date order to build tax lots (parcels),
 * realised CGT lines, and annual net capital gain / carried-forward loss.
 *
 * Australian rules modelled (simplified prototype — not tax advice):
 *  - Each acquisition creates a parcel (lot) with its own CGT acquisition date.
 *  - Cost base adjustments: return of capital (G1), tax-deferred (E4),
 *    AMIT cost base net amount increase / decrease (E10), capital calls,
 *    incidental costs. Excess over cost base => immediate capital gain.
 *  - Corporate actions: bonus issue, split, consolidation, demerger, scrip-for-scrip rollover.
 *  - Pre-reform (before reformDate): CGT discount for parcels held > 12 months
 *    (trust 50%, complying super 33⅓%, company 0%).
 *  - 2026 CGT reform (Treasury Laws Amendment (Tax Reform No.1) 2026), from 1 July 2027
 *    for in-scope entities (individuals, most trusts; MIT/AMIT & super excluded):
 *      * Market value method: parcels held at the reform date are deemed reset to market
 *        value. Gain to the reset date keeps the discount treatment; gain after is
 *        calculated on the MV cost base.
 *      * Post-reform gains: cost base indexed by CPI (held > 12 months), no discount,
 *        subject to a 30% minimum tax (reported, applied at taxpayer level).
 *  - Annual: current-year losses then carried-forward losses applied to gains
 *    (configurable bucket order), then discount on remaining discountable gains.
 */
(function (g) {
  'use strict';

  const EPS = 1e-9;
  const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

  // ---------- Transaction type catalogue ----------
  const TX_TYPES = {
    // Acquisitions — create a new parcel with its own CGT date
    PURCHASE:        { label: 'Purchase', cat: 'Acquisition', fields: ['units', 'price', 'fees'], cgt: '—',
      desc: 'Acquisition of a new parcel. Cost base element 1 (consideration) + element 2 (brokerage / incidental costs). CGT date = contract (trade) date.' },
    DRP:             { label: 'Distribution / Dividend Reinvestment', cat: 'Acquisition', fields: ['units', 'price', 'fees'], cgt: '—',
      desc: 'Units issued under a reinvestment plan. New parcel; cost base = amount reinvested; CGT date = issue date.' },
    RIGHTS_EXERCISE: { label: 'Rights / Option Exercise', cat: 'Acquisition', fields: ['units', 'price', 'fees'], cgt: '—',
      desc: 'Shares/units acquired on exercise of rights or options (s130-40). New parcel acquired at exercise date; cost base = exercise price (+ cost of rights).' },
    TRANSFER_IN:     { label: 'In-specie Transfer In', cat: 'Acquisition', fields: ['units', 'price', 'fees', 'cgtDate'], cgt: '—',
      desc: 'Asset received in-specie. Cost base = market value at transfer (enter MV per unit as price). Override CGT date only where a rollover preserves the original date.' },

    // Disposals — consume parcels (use the Disposal page for lot allocation)
    SALE:            { label: 'Sale', cat: 'Disposal', fields: ['units', 'price', 'fees'], cgt: 'A1', disposal: true,
      desc: 'CGT event A1. Capital proceeds less cost base of the parcels allocated (FIFO / LIFO / HIFO / most tax-effective / specific ID).' },
    REDEMPTION:      { label: 'Redemption', cat: 'Disposal', fields: ['units', 'price', 'fees'], cgt: 'C2', disposal: true,
      desc: 'Redemption / cancellation of units for consideration (CGT event C2).' },
    TRANSFER_OUT:    { label: 'In-specie Transfer Out', cat: 'Disposal', fields: ['units', 'price', 'fees'], cgt: 'A1', disposal: true,
      desc: 'Asset transferred in-specie. Market value substitution rule — enter market value per unit as price.' },
    WRITE_OFF:       { label: 'Worthless / Write-off', cat: 'Disposal', fields: ['units'], cgt: 'C1/C2', disposal: true,
      desc: 'Asset ceases to exist / liquidator declaration. Capital proceeds nil — realises a capital loss equal to the reduced cost base.' },

    // Cost base adjustments — pro-rata across open parcels of the position
    RETURN_OF_CAPITAL: { label: 'Return of Capital', cat: 'Cost Base Adjustment', fields: ['amount'], cgt: 'G1', reduce: true,
      desc: 'Non-assessable return of capital. Reduces cost base; any excess over cost base is a capital gain (CGT event G1).' },
    TAX_DEFERRED:      { label: 'Tax-deferred Distribution (non-AMIT)', cat: 'Cost Base Adjustment', fields: ['amount'], cgt: 'E4', reduce: true,
      desc: 'Non-assessable part of a unit trust distribution. Reduces cost base; excess is a capital gain (CGT event E4).' },
    AMIT_CB_DECREASE:  { label: 'AMIT Cost Base Net Decrease', cat: 'Cost Base Adjustment', fields: ['amount'], cgt: 'E10', reduce: true,
      desc: 'AMIT cost base net amount (excess) per AMMA statement. Reduces cost base; excess is a capital gain (CGT event E10).' },
    AMIT_CB_INCREASE:  { label: 'AMIT Cost Base Net Increase', cat: 'Cost Base Adjustment', fields: ['amount'], cgt: '—', increase: true,
      desc: 'AMIT cost base net amount (shortfall) per AMMA statement. Increases cost base.' },
    CAPITAL_CALL:      { label: 'Capital Call / Instalment', cat: 'Cost Base Adjustment', fields: ['amount'], cgt: '—', increase: true,
      desc: 'Further capital paid on units already held (partly-paid units, PE commitments). Increases cost base; CGT date of the parcel unchanged.' },
    COST_BASE_ADJ:     { label: 'Cost Base Adjustment (Other)', cat: 'Cost Base Adjustment', fields: ['amount'], cgt: '—', signed: true,
      desc: 'Other cost base elements: incidental costs (el. 2), non-deductible holding costs (el. 3), capital expenditure (el. 4/5). Signed amount; negative reduces (no gain if below nil).' },

    // Corporate actions
    BONUS_ISSUE:     { label: 'Bonus Issue', cat: 'Corporate Action', fields: ['ratio'], cgt: '—',
      desc: 'Non-assessable bonus units/shares. Ratio = new units per 1 held. Cost base spread over original + bonus units; CGT date of original parcel retained (s130-20).' },
    SPLIT:           { label: 'Share / Unit Split', cat: 'Corporate Action', fields: ['ratio'], cgt: '—',
      desc: 'Units multiplied by ratio (e.g. 2 = 2-for-1). No CGT event (s112-25); cost base and CGT date unchanged.' },
    CONSOLIDATION:   { label: 'Consolidation', cat: 'Corporate Action', fields: ['ratio'], cgt: '—',
      desc: 'Units multiplied by ratio (e.g. 0.1 = 1-for-10). No CGT event; cost base and CGT date unchanged.' },
    DEMERGER:        { label: 'Demerger', cat: 'Corporate Action', fields: ['ratio', 'cbPct', 'targetPositionId'], cgt: 'G1 rollover',
      desc: 'Demerger rollover (Div 125). Ratio = new units per 1 held. Cost base % (per ATO class ruling) moves to the demerged entity; new parcels inherit the original CGT dates.' },
    SCRIP_ROLLOVER:  { label: 'Scrip-for-Scrip Rollover', cat: 'Corporate Action', fields: ['ratio', 'targetPositionId'], cgt: 'A1 rollover',
      desc: 'Subdiv 124-M rollover. All parcels exchanged for target security at ratio; cost base and CGT dates carried over.' },
  };

  const DISPOSAL_TYPES = Object.keys(TX_TYPES).filter((k) => TX_TYPES[k].disposal);

  const ENTITY_TYPES = {
    UNIT_TRUST:     { label: 'Unit Trust (non-MIT)', discountKey: 'TRUST', reformDefault: true },
    DISCRETIONARY:  { label: 'Discretionary / Family Trust', discountKey: 'TRUST', reformDefault: true },
    MIT:            { label: 'Managed Investment Trust (MIT)', discountKey: 'TRUST', reformDefault: false },
    AMIT:           { label: 'Attribution MIT (AMIT)', discountKey: 'TRUST', reformDefault: false },
    SUPER:          { label: 'Complying Super Fund', discountKey: 'SUPER', reformDefault: false },
    COMPANY:        { label: 'Company / Corporate Unit Trust', discountKey: 'COMPANY', reformDefault: false },
  };

  const CATS = {
    DISCOUNT: 'Discountable gain',
    NON_DISCOUNT: 'Non-discount gain',
    INDEXED: 'Indexed gain (post-reform)',
    LOSS: 'Capital loss',
  };

  const ALLOC_METHODS = {
    FIFO: 'FIFO — first in, first out',
    LIFO: 'LIFO — last in, first out',
    HIFO: 'HIFO — highest cost first',
    MIN_TAX: 'Most tax-effective',
    SPECIFIC: 'Specific identification',
  };

  // ---------- date helpers (ISO yyyy-mm-dd strings compare lexically) ----------
  function addYears(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y + n, m - 1, d));
    // 29 Feb -> 28 Feb / 1 Mar handling: JS rolls to 1 Mar, acceptable
    return dt.toISOString().slice(0, 10);
  }
  // "at least 12 months" — excludes acquisition & disposal days => disposal strictly after anniversary
  function heldOver12m(acqDate, dispDate) { return dispDate > addYears(acqDate, 1); }
  function lastDayOfMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function pad(n) { return String(n).padStart(2, '0'); }

  function fyRange(fund, fy) {
    const em = Number(fund.fyEndMonth || 6);
    const end = `${fy}-${pad(em)}-${pad(lastDayOfMonth(fy, em))}`;
    const prevEnd = `${fy - 1}-${pad(em)}-${pad(lastDayOfMonth(fy - 1, em))}`;
    const start = new Date(Date.parse(prevEnd + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
    return { start, end };
  }
  function fyOf(fund, date) {
    const em = Number(fund.fyEndMonth || 6);
    const [y, m] = date.split('-').map(Number);
    return m > em ? y + 1 : y;
  }
  function fyLabel(fund, fy) {
    const em = Number(fund ? fund.fyEndMonth || 6 : 6);
    return em === 12 ? `FY${fy}` : `FY${fy - 1}-${String(fy).slice(2)}`;
  }

  // ---------- reference data lookups ----------
  function priceOn(S, securityId, date) {
    let best = null;
    for (const p of S.prices) {
      if (p.securityId !== securityId || p.date > date) continue;
      if (!best || p.date > best.date) best = p;
    }
    return best;
  }
  function cpiOn(S, date) {
    let best = null;
    for (const c of S.cpi) {
      if (c.periodEnd > date) continue;
      if (!best || c.periodEnd > best.periodEnd) best = c;
    }
    return best;
  }
  function indexFactor(S, baseDate, dispDate) {
    const a = cpiOn(S, baseDate), b = cpiOn(S, dispDate);
    if (!a || !b) return { factor: 1, missing: true };
    const f = Math.round((b.index / a.index) * 1000) / 1000; // 3 d.p. as per historical s960-275
    return { factor: Math.max(1, f), from: a, to: b };
  }
  function discountRate(S, fund) {
    const key = (ENTITY_TYPES[fund.entityType] || ENTITY_TYPES.UNIT_TRUST).discountKey;
    return Number(S.settings.discountRates[key] || 0);
  }
  function reformApplies(fund) {
    if (fund.reformApplies === true || fund.reformApplies === false) return fund.reformApplies;
    return !!(ENTITY_TYPES[fund.entityType] || {}).reformDefault;
  }

  // ---------- gain components for one parcel slice ----------
  /*
   * ctx: { S, fund, inScope, rate, cgtDate, indexBase, date, proceeds, cb, pre }
   * pre: { cb, mv } present when the parcel crossed the reform date (market value method)
   */
  function gainComponents(ctx) {
    const { S, inScope, rate, cgtDate, date, proceeds, cb, pre } = ctx;
    const reformDate = S.settings.reformDate;
    const over12 = heldOver12m(cgtDate, date);
    const out = [];
    const discCat = (gain) => gain < 0 ? 'LOSS' : (over12 && rate > 0 ? 'DISCOUNT' : 'NON_DISCOUNT');

    if (!inScope || date < reformDate) {
      const gain = r2(proceeds - cb);
      out.push({ component: 'FULL', proceeds, costBase: cb, gain, category: discCat(gain) });
      return out;
    }
    if (pre) {
      // Market value method — pre-reform segment: MV at reset less original cost base, old rules
      const g1 = r2(pre.mv - pre.cb);
      out.push({ component: 'PRE-REFORM', proceeds: r2(pre.mv), costBase: r2(pre.cb), gain: g1, category: discCat(g1), note: 'MV at reform date' });
    }
    // Post-reform segment: indexation, no discount
    const base = ctx.indexBase || (cgtDate >= reformDate ? cgtDate : reformDate);
    const raw = r2(proceeds - cb);
    const seg = pre ? 'POST-REFORM' : 'FULL';
    if (raw < 0) {
      out.push({ component: seg, proceeds, costBase: cb, gain: raw, category: 'LOSS', note: 'Loss on unindexed (reduced) cost base' });
    } else if (over12) {
      const ix = indexFactor(S, base, date);
      const icb = r2(cb * ix.factor);
      const gain = r2(Math.max(0, proceeds - icb));
      out.push({ component: seg, proceeds, costBase: cb, indexFactor: ix.factor, indexedCostBase: icb, gain,
        category: 'INDEXED', note: ix.missing ? 'CPI missing — factor 1.000 used' : `CPI ${ix.from.quarter} → ${ix.to.quarter}` });
    } else {
      out.push({ component: seg, proceeds, costBase: cb, gain: raw, category: 'NON_DISCOUNT', note: 'Held ≤ 12 months — no indexation' });
    }
    return out;
  }

  function taxableEffect(comps, rate) {
    return comps.reduce((s, c) => {
      if (c.category === 'LOSS') return s + c.gain; // negative
      if (c.category === 'DISCOUNT') return s + c.gain * (1 - rate);
      return s + c.gain;
    }, 0);
  }

  // ---------- lot selection ----------
  function sortLots(lots, method, scoreFn) {
    const arr = lots.slice();
    if (method === 'LIFO') arr.sort((a, b) => b.cgtDate.localeCompare(a.cgtDate) || b.seq - a.seq);
    else if (method === 'HIFO') arr.sort((a, b) => (b.costBase / b.units) - (a.costBase / a.units) || a.seq - b.seq);
    else if (method === 'MIN_TAX' && scoreFn) arr.sort((a, b) => scoreFn(a) - scoreFn(b) || a.seq - b.seq);
    else arr.sort((a, b) => a.cgtDate.localeCompare(b.cgtDate) || a.seq - b.seq); // FIFO
    return arr;
  }

  function allocate(lots, units, method, scoreFn) {
    const out = [];
    let left = units;
    for (const lot of sortLots(lots, method, scoreFn)) {
      if (left <= EPS) break;
      const u = Math.min(lot.units, left);
      if (u > EPS) { out.push({ lotId: lot.id, units: u }); left -= u; }
    }
    return { allocations: out, shortfall: left > EPS ? left : 0 };
  }

  // ---------- replay ----------
  function cloneLot(l) { return Object.assign({}, l, { reset: l.reset ? Object.assign({}, l.reset) : null }); }

  function replayFund(S, fundId, upTo, opt) {
    opt = opt || {};
    const fund = S.funds.find((f) => f.id === fundId);
    if (!fund) throw new Error('Unknown fund ' + fundId);
    const inScope = reformApplies(fund);
    const rate = discountRate(S, fund);
    const reformDate = S.settings.reformDate;
    const posMap = Object.fromEntries(S.positions.map((p) => [p.id, p]));
    const txs = S.transactions
      .filter((t) => t.fundId === fundId && (!upTo || t.tradeDate <= upTo) && t.id !== opt.excludeTxId)
      .sort((a, b) => a.tradeDate.localeCompare(b.tradeDate) || (a.seq || 0) - (b.seq || 0));

    let lots = [];
    const lines = [];
    const warnings = [];
    const ledger = []; // per tx effect, for running balances
    let seq = 0;
    let resetDone = false;

    const openLots = (positionId) => lots.filter((l) => l.positionId === positionId && l.units > EPS);

    function doReset() {
      if (resetDone || !inScope) return;
      resetDone = true;
      for (const lot of lots) {
        if (lot.units <= EPS) continue;
        const pos = posMap[lot.positionId];
        const p = priceOn(S, pos.securityId, S.settings.mvValuationDate);
        let mv;
        if (!p) {
          mv = lot.costBase;
          warnings.push(`No market value on/before ${S.settings.mvValuationDate} for ${pos.name} — reset at cost base (pre-reform gain = 0).`);
        } else {
          mv = r2(lot.units * p.price);
          const age = (Date.parse(S.settings.mvValuationDate) - Date.parse(p.date)) / 86400000;
          if (age > 7) warnings.push(`Reform MV for ${pos.name} uses stale price dated ${p.date}.`);
        }
        lot.reset = { costBase: lot.costBase, mv, price: p ? p.price : null, priceDate: p ? p.date : null };
        lot.costBase = mv;
        lot.indexBase = reformDate;
      }
    }

    function newLot(tx, positionId, units, costBase, cgtDate, extra) {
      const lot = Object.assign({
        id: tx.id + (extra && extra.suffix ? ':' + extra.suffix : ''),
        fundId, positionId, cgtDate, units, origUnits: units, costBase: r2(costBase), origCost: r2(costBase),
        indexBase: inScope && cgtDate >= reformDate ? cgtDate : null, reset: null, seq: seq++, sourceTxId: tx.id,
      }, extra && extra.props);
      delete lot.suffix;
      lots.push(lot);
      return lot;
    }

    function disposeSlice(lot, units, proceeds, tx, cgtEvent) {
      const f = units / lot.units;
      const cb = r2(lot.costBase * f);
      let pre = null;
      if (lot.reset) {
        pre = { cb: lot.reset.costBase * f, mv: lot.reset.mv * f };
        lot.reset.costBase -= pre.cb; lot.reset.mv -= pre.mv;
      }
      lot.costBase = r2(lot.costBase - cb);
      lot.units -= units;
      if (lot.units < EPS) lot.units = 0;
      const comps = gainComponents({ S, fund, inScope, rate, cgtDate: lot.cgtDate, indexBase: lot.indexBase,
        date: tx.tradeDate, proceeds: r2(proceeds), cb, pre });
      for (const c of comps) {
        lines.push(Object.assign({ date: tx.tradeDate, txId: tx.id, txType: tx.type, cgtEvent, positionId: lot.positionId,
          lotId: lot.id, cgtDate: lot.cgtDate, units }, c));
      }
      return comps;
    }

    function excessGain(lot, amount, tx, cgtEvent) {
      const over12 = heldOver12m(lot.cgtDate, tx.tradeDate);
      const post = inScope && tx.tradeDate >= reformDate;
      const cat = post ? 'NON_DISCOUNT' : (over12 && rate > 0 ? 'DISCOUNT' : 'NON_DISCOUNT');
      lines.push({ date: tx.tradeDate, txId: tx.id, txType: tx.type, cgtEvent, positionId: lot.positionId, lotId: lot.id,
        cgtDate: lot.cgtDate, units: 0, component: 'EXCESS', proceeds: r2(amount), costBase: 0, gain: r2(amount), category: cat,
        note: 'Reduction exceeds cost base' });
    }

    for (const tx of txs) {
      if (inScope && !resetDone && tx.tradeDate >= reformDate) doReset();
      const T = TX_TYPES[tx.type];
      if (!T) { warnings.push(`Unknown transaction type ${tx.type} on ${tx.id}`); continue; }
      const pos = posMap[tx.positionId];
      if (!pos) { warnings.push(`Transaction ${tx.id} references missing position ${tx.positionId}`); continue; }
      const units = Number(tx.units || 0), price = Number(tx.price || 0), fees = Number(tx.fees || 0);
      const before = openLots(tx.positionId).reduce((s, l) => s + l.units, 0);
      const cbBefore = openLots(tx.positionId).reduce((s, l) => s + l.costBase, 0);
      let gainTotal = 0;

      if (T.cat === 'Acquisition') {
        const cost = tx.amount != null && tx.amount !== '' && !price ? Number(tx.amount) + fees : units * price + fees;
        newLot(tx, tx.positionId, units, cost, tx.cgtDate || tx.tradeDate);
      } else if (T.disposal) {
        const avail = openLots(tx.positionId);
        let allocs = tx.allocations && tx.allocations.length ? tx.allocations : null;
        if (allocs) {
          const ok = allocs.every((a) => { const l = avail.find((x) => x.id === a.lotId); return l && l.units + EPS >= a.units; });
          if (!ok) { warnings.push(`Saved lot allocation on ${tx.id} no longer valid — re-allocated using ${tx.allocMethod || 'FIFO'}.`); allocs = null; }
        }
        if (!allocs) {
          const scoreFn = (l) => taxableEffect(gainComponents({ S, fund, inScope, rate, cgtDate: l.cgtDate, indexBase: l.indexBase,
            date: tx.tradeDate, proceeds: price * l.units, cb: l.costBase, pre: l.reset ? { cb: l.reset.costBase, mv: l.reset.mv } : null }), rate) / l.units;
          const res = allocate(avail, units, tx.allocMethod === 'SPECIFIC' ? 'FIFO' : (tx.allocMethod || 'FIFO'), scoreFn);
          allocs = res.allocations;
          if (res.shortfall) warnings.push(`${tx.id}: disposal of ${units} units exceeds holding by ${res.shortfall.toFixed(4)} units (short sale not supported).`);
        }
        const totalU = allocs.reduce((s, a) => s + a.units, 0);
        const netProceeds = tx.type === 'WRITE_OFF' ? 0 : units * price - fees;
        for (const a of allocs) {
          const lot = avail.find((x) => x.id === a.lotId);
          const share = totalU ? netProceeds * (a.units / totalU) : 0;
          const comps = disposeSlice(lot, a.units, share, tx, T.cgt);
          gainTotal += comps.reduce((s, c) => s + c.gain, 0);
        }
      } else if (T.cat === 'Cost Base Adjustment') {
        const avail = openLots(tx.positionId);
        const tu = avail.reduce((s, l) => s + l.units, 0);
        let amt = Number(tx.amount || 0);
        if (!tu) warnings.push(`${tx.id}: ${T.label} on ${tx.tradeDate} but no units held.`);
        for (const lot of avail) {
          const share = amt * lot.units / tu;
          if (T.increase || (T.signed && share >= 0)) {
            lot.costBase = r2(lot.costBase + share);
          } else {
            const red = Math.abs(share);
            if (red <= lot.costBase + EPS) lot.costBase = r2(lot.costBase - red);
            else {
              const excess = red - lot.costBase; lot.costBase = 0;
              if (T.reduce) { excessGain(lot, excess, tx, T.cgt); gainTotal += excess; }
              else warnings.push(`${tx.id}: adjustment reduces ${lot.id} below nil — floored at 0.`);
            }
          }
        }
      } else if (tx.type === 'BONUS_ISSUE' || tx.type === 'SPLIT' || tx.type === 'CONSOLIDATION') {
        const ratio = Number(tx.ratio || 0);
        const mult = tx.type === 'BONUS_ISSUE' ? 1 + ratio : ratio;
        for (const lot of openLots(tx.positionId)) lot.units = lot.units * mult;
      } else if (tx.type === 'DEMERGER' || tx.type === 'SCRIP_ROLLOVER') {
        const target = posMap[tx.targetPositionId];
        if (!target) { warnings.push(`${tx.id}: target position missing.`); continue; }
        const ratio = Number(tx.ratio || 0);
        const pct = tx.type === 'SCRIP_ROLLOVER' ? 1 : Number(tx.cbPct || 0) / 100;
        for (const lot of openLots(tx.positionId)) {
          const moveCb = r2(lot.costBase * pct);
          const nl = newLot(tx, target.id, lot.units * ratio, moveCb, lot.cgtDate, { suffix: lot.id });
          nl.indexBase = lot.indexBase;
          if (lot.reset) {
            nl.reset = { costBase: lot.reset.costBase * pct, mv: lot.reset.mv * pct, price: null, priceDate: lot.reset.priceDate };
            lot.reset.costBase -= nl.reset.costBase; lot.reset.mv -= nl.reset.mv;
          }
          lot.costBase = r2(lot.costBase - moveCb);
          if (tx.type === 'SCRIP_ROLLOVER') lot.units = 0;
        }
      }

      const after = openLots(tx.positionId).reduce((s, l) => s + l.units, 0);
      const cbAfter = openLots(tx.positionId).reduce((s, l) => s + l.costBase, 0);
      ledger.push({ txId: tx.id, positionId: tx.positionId, date: tx.tradeDate, type: tx.type,
        unitsDelta: after - before, unitsAfter: after, costBaseDelta: r2(cbAfter - cbBefore), costBaseAfter: r2(cbAfter), realised: r2(gainTotal) });
      if (tx.targetPositionId && posMap[tx.targetPositionId]) {
        const tu = openLots(tx.targetPositionId).reduce((s, l) => s + l.units, 0);
        const tcb = openLots(tx.targetPositionId).reduce((s, l) => s + l.costBase, 0);
        ledger.push({ txId: tx.id, positionId: tx.targetPositionId, date: tx.tradeDate, type: tx.type, unitsAfter: tu, costBaseAfter: r2(tcb), unitsDelta: null, costBaseDelta: null, realised: 0 });
      }
    }
    if (inScope && !resetDone && upTo && upTo >= reformDate) doReset();

    return { fund, inScope, rate, lots: lots.filter((l) => l.units > EPS).map(cloneLot), lines, warnings: [...new Set(warnings)], ledger };
  }

  // ---------- disposal preview ----------
  function previewDisposal(S, p) {
    // p: { fundId, positionId, date, units, price, fees, type, method, specific: {lotId: units} }
    const st = replayFund(S, p.fundId, p.date, { excludeTxId: p.excludeTxId });
    const fund = st.fund;
    const lots = st.lots.filter((l) => l.positionId === p.positionId);
    const units = Number(p.units || 0), price = p.type === 'WRITE_OFF' ? 0 : Number(p.price || 0), fees = Number(p.fees || 0);
    const perUnitNet = units ? (units * price - fees) / units : price;
    const compsFor = (l, u) => {
      const f = u / l.units;
      return gainComponents({ S, fund, inScope: st.inScope, rate: st.rate, cgtDate: l.cgtDate, indexBase: l.indexBase,
        date: p.date, proceeds: r2(perUnitNet * u), cb: r2(l.costBase * f), pre: l.reset ? { cb: l.reset.costBase * f, mv: l.reset.mv * f } : null });
    };
    const scoreFn = (l) => taxableEffect(compsFor(l, l.units), st.rate) / l.units;

    function run(method) {
      let allocations, shortfall = 0;
      if (method === 'SPECIFIC') {
        allocations = lots.map((l) => ({ lotId: l.id, units: Math.min(l.units, Number((p.specific || {})[l.id] || 0)) })).filter((a) => a.units > EPS);
        const tot = allocations.reduce((s, a) => s + a.units, 0);
        shortfall = units - tot > EPS ? units - tot : 0;
      } else ({ allocations, shortfall } = allocate(lots, units, method, scoreFn));
      const rows = allocations.map((a) => {
        const l = lots.find((x) => x.id === a.lotId);
        const comps = compsFor(l, a.units);
        return { lot: l, units: a.units, comps, gain: r2(comps.reduce((s, c) => s + c.gain, 0)), taxable: r2(taxableEffect(comps, st.rate)) };
      });
      return { method, allocations, shortfall, rows,
        totalGain: r2(rows.reduce((s, r) => s + r.gain, 0)), totalTaxable: r2(rows.reduce((s, r) => s + r.taxable, 0)),
        proceeds: r2(rows.reduce((s, r) => s + perUnitNet * r.units, 0)) };
    }
    const comparison = ['FIFO', 'LIFO', 'HIFO', 'MIN_TAX'].map(run);
    const chosen = run(p.method || 'FIFO');
    return { lots, chosen, comparison, rate: st.rate, inScope: st.inScope, warnings: st.warnings,
      held: lots.reduce((s, l) => s + l.units, 0), scores: Object.fromEntries(lots.map((l) => [l.id, scoreFn(l)])) };
  }

  // ---------- annual capital gain / loss ----------
  function openingCarryForward(S, fund, fy) {
    const prior = S.taxResults.filter((r) => r.fundId === fund.id && r.fy < fy && r.status === 'Confirmed').sort((a, b) => b.fy - a.fy)[0];
    if (prior) return { amount: prior.closingCfLoss, source: `Confirmed ${fyLabel(fund, prior.fy)}`, priorFy: prior.fy };
    return { amount: Number(fund.openingCfLoss || 0), source: 'Fund opening balance', priorFy: null };
  }

  function computeFY(S, fundId, fy) {
    const fund = S.funds.find((f) => f.id === fundId);
    const { start, end } = fyRange(fund, fy);
    const st = replayFund(S, fundId, end);
    const lines = st.lines.filter((l) => l.date >= start && l.date <= end);
    const warnings = st.warnings.slice();
    const sum = (cat) => r2(lines.filter((l) => l.category === cat).reduce((s, l) => s + l.gain, 0));
    const gross = { DISCOUNT: sum('DISCOUNT'), NON_DISCOUNT: sum('NON_DISCOUNT'), INDEXED: sum('INDEXED') };
    const currentLoss = r2(-sum('LOSS'));
    const ob = openingCarryForward(S, fund, fy);
    if (ob.priorFy != null && ob.priorFy !== fy - 1) warnings.push(`Latest confirmed year is ${fyLabel(fund, ob.priorFy)} — intervening years are not confirmed; opening carried-forward loss may be wrong.`);
    if (ob.priorFy == null) {
      const earlier = S.transactions.some((t) => t.fundId === fundId && t.tradeDate < start);
      if (earlier && Number(fund.firstFy || 0) < fy) warnings.push('No prior year has been confirmed — using fund opening carried-forward loss.');
    }

    let curLeft = currentLoss, cfLeft = r2(ob.amount);
    const application = [];
    const order = S.settings.lossOrder || ['NON_DISCOUNT', 'INDEXED', 'DISCOUNT'];
    const remaining = Object.assign({}, gross);
    for (const b of order) {
      const g0 = remaining[b];
      const useCur = Math.min(curLeft, g0); curLeft = r2(curLeft - useCur);
      const useCf = Math.min(cfLeft, r2(g0 - useCur)); cfLeft = r2(cfLeft - useCf);
      remaining[b] = r2(g0 - useCur - useCf);
      application.push({ bucket: b, gross: g0, currentLossApplied: r2(useCur), cfLossApplied: r2(useCf), remaining: remaining[b] });
    }
    const discountApplied = r2(remaining.DISCOUNT * st.rate);
    const netCapitalGain = r2(remaining.NON_DISCOUNT + remaining.INDEXED + remaining.DISCOUNT - discountApplied);
    const closingCfLoss = r2(curLeft + cfLeft);
    // 30% minimum tax applies to post-reform indexed gains remaining after losses (reported only; applied at taxpayer level)
    const minTaxBase = remaining.INDEXED;

    return {
      fundId, fy, fyLabel: fyLabel(fund, fy), start, end, entityType: fund.entityType, inScope: st.inScope,
      discountRate: st.rate, gross, currentLoss, openingCfLoss: r2(ob.amount), openingSource: ob.source,
      application, remaining, discountApplied, netCapitalGain,
      currentLossUsed: r2(currentLoss - curLeft), cfLossUsed: r2(ob.amount - cfLeft), currentLossUnused: r2(curLeft),
      closingCfLoss,
      minTax: { base: r2(minTaxBase), rate: S.settings.minTaxRate, amount: r2(minTaxBase * S.settings.minTaxRate) },
      lines, warnings,
    };
  }

  function holdings(S, fundId, asOf) {
    const st = replayFund(S, fundId, asOf);
    const byPos = {};
    for (const l of st.lots) {
      const b = byPos[l.positionId] || (byPos[l.positionId] = { positionId: l.positionId, units: 0, costBase: 0, lots: 0 });
      b.units += l.units; b.costBase += l.costBase; b.lots++;
    }
    const rows = Object.values(byPos).map((b) => {
      const pos = S.positions.find((p) => p.id === b.positionId);
      const px = priceOn(S, pos.securityId, asOf);
      const mv = px ? r2(b.units * px.price) : null;
      return Object.assign(b, { costBase: r2(b.costBase), position: pos, price: px, mv, unrealised: mv != null ? r2(mv - b.costBase) : null });
    });
    return { rows, warnings: st.warnings, inScope: st.inScope, lots: st.lots };
  }

  g.Engine = { TX_TYPES, DISPOSAL_TYPES, ENTITY_TYPES, CATS, ALLOC_METHODS, r2, addYears, heldOver12m, fyRange, fyOf, fyLabel,
    priceOn, cpiOn, indexFactor, discountRate, reformApplies, gainComponents, taxableEffect, allocate,
    replayFund, previewDisposal, computeFY, holdings, openingCarryForward };
})(typeof window !== 'undefined' ? window : globalThis);
