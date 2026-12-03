# Trust Tax: CGT calculation system (prototype)

This is a web-based prototype for calculating capital gains tax (CGT) for Australian trusts and funds. It has two parts:

- **`frontend/`**: a working single-page app. It's plain HTML, CSS and JS, with no build step. Data is saved in the browser's `localStorage` and the app loads a demo dataset the first time it runs.
- **`db/schema.sql`**: the SQL Server schema for the production database.

## Run

```bash
cd trust-tax/frontend
python3 -m http.server 8080   # open http://localhost:8080
```

Go to **Tax Settings → Reset demo data** to reload the demo dataset.

## Pages

| Area | Page | Purpose |
|---|---|---|
| Master data | **Funds** / New Fund / Fund detail | Name, Fund ID, VPM ID, Investran ID, Aladdin ticker, entity type, financial year end, financial years, opening carried-forward loss |
| | **Securities** / New Security | Name, ID, VPM ID, Investran ID, **Aladdin BCUSIP**, ISIN, AMIT flag |
| | **Positions** / New Position / Position detail | One position per fund × security, with name, ID, VPM ID and Investran ID. The detail page shows open parcels, each with its own CGT date, and a ledger with running unit and cost base balances |
| Transactions | **Transactions** (by fund) / New Transaction | All transaction types, with a help panel that explains how each one is taxed |
| | **Disposal** | Choose a position, units and price, then allocate parcels by FIFO, LIFO, HIFO, most tax-effective or specific ID. The page compares the methods side by side and generates the disposal transaction |
| Valuation | **Market Values** | Enter prices for one security or for a whole date at once. A separate tab handles the 30 Jun 2027 reform valuation |
| | **Holdings** | Running unit balance, cost base and market value for a fund on any date, using the latest price on or before that date |
| | **Tax Lots** | All open parcels in a fund, with CGT date, cost base, reform market value reset and index base date |
| Tax | **Capital Gain / Loss** | Annual calculation for a fund and financial year: method statement, loss application, carried-forward roll-forward, CGT event lines, CSV export and **Confirm** |
| | **Tax History** | Confirmed results for each year. The closing carried-forward loss becomes the next year's opening balance. Only the latest confirmed year can be reopened |
| Reference | **CPI Index**, **Tax Settings** | CPI figures for indexation, reform dates, discount rates, the minimum tax rate and the order in which losses are applied |

## Transaction types (what affects cost base)

| Category | Types | CGT |
|---|---|---|
| Acquisition (creates a parcel with its own CGT date) | Purchase, DRP, Rights/Option exercise, In-specie transfer in | none |
| Disposal | Sale (A1), Redemption (C2), In-specie transfer out (A1, market value substituted), Write-off (C1/C2) | capital gain or loss |
| Cost base reduction (an amount above the cost base is a capital gain) | Return of capital (G1), Tax-deferred distribution (E4), AMIT cost base net decrease (E10) | |
| Cost base increase | AMIT cost base net increase, Capital call / instalment, Other cost base adjustment (elements 2–5, signed) | |
| Corporate action | Bonus issue, Split, Consolidation, Demerger (Div 125), Scrip-for-scrip rollover (Subdiv 124-M) | rollovers keep the original CGT date |

## Tax logic (engine: `frontend/js/engine.js`)

- **Before the reform, and for excluded entities:** the CGT discount applies to parcels held for more than 12 months. The rate is 50% for trusts, 33⅓% for complying super funds and 0% for companies.
- **2026 CGT reform** (Treasury Laws Amendment (Tax Reform No.1) 2026), from **1 Jul 2027**. It applies to unit trusts and discretionary trusts. MITs, AMITs and super funds are excluded by default, and each fund can override this.
  - **Market value method:** every parcel held at the reform date is treated as reset to its market value, using the price on 30 Jun 2027. When the parcel is later sold, the gain is split into two parts:
    - The **pre-reform** part (market value minus original cost base) keeps the discount treatment.
    - The **post-reform** part (proceeds minus the market value cost base) gets **CPI indexation** if the parcel was held for more than 12 months. There is no discount on this part.
  - Losses are calculated on the unindexed reduced cost base.
  - The **30% minimum tax** on indexed gains left after losses is reported only. It is applied at the taxpayer level.
- **Annual net capital gain:**
  1. Current-year losses are applied first, then carried-forward losses. Both are applied to each type of gain in the order set in Settings (default: non-discount → indexed → discountable).
  2. The discount is applied to the discountable gains that remain.
  3. Any unused loss becomes the closing carried-forward loss.
  4. Confirming a year saves a snapshot and locks the transactions in that year.

The demo fund **RFDT (Reform Scenario Demo Trust)** has transactions dated in the future, from FY2027-28 to FY2028-29. It shows the pre-reform/post-reform split and indexation working.

> This is a prototype and not tax advice. Seeded prices, CPI figures and identifiers are sample data. Check the rules against the enacted legislation and ATO guidance before relying on them.

## Database (`db/schema.sql`)

Schemas: `ref` (reference data), `mst` (master data), `trn` (transactions), `tax` (parcels and results).

- `ref.entity_type`, `ref.transaction_type` (CGT event and cost base effect metadata), `ref.cgt_category`, `ref.allocation_method`, `ref.tax_setting` (effective-dated), `ref.cpi_index`
- `mst.fund` (unique fund code, VPM ID, Investran ID and Aladdin ticker), `mst.fund_financial_year`, `mst.security` (unique VPM ID, Investran ID and Aladdin BCUSIP), `mst.security_price`, `mst.position` (unique VPM ID and Investran ID, one open position per fund × security)
- `trn.txn`, `trn.txn_lot_allocation` (which parcels each disposal used)
- `tax.tax_lot` (parcel with CGT date and a snapshot of the reform market value reset), `tax.tax_lot_movement` (every change to a parcel; used for running balances)
- `tax.tax_calculation` (draft, confirmed and superseded runs), `tax.tax_calculation_loss_application`, `tax.cgt_event_line`, `tax.capital_loss_ledger` (carried-forward loss roll-forward)
- `tax.fn_holdings_asof`, `mst.fn_price_asof`, `tax.v_tax_history`, and a trigger that blocks changes to transactions in confirmed years
