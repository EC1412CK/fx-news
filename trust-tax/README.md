# Trust Tax: CGT calculation system (prototype)

This is a web-based prototype for calculating capital gains tax (CGT) for Australian trusts and funds. It has two parts:

- **`frontend/`**: a working single-page app. It's plain HTML, CSS and JS, with no build step. Data is saved in the browser's `localStorage` and the app loads a demo dataset the first time it runs.
- **`db/schema.sql`**: the SQL Server schema for the production database.

## Run

```bash
cd trust-tax/frontend
python3 -m http.server 8080   # open http://localhost:8080
```

Go to **Tax Settings → Reset demo data** to reload the demo dataset (this needs a user administrator).

### Open on a phone (single HTML file)

```bash
python3 build_single_html.py   # writes dist/trust-tax-demo.html (CSS + JS inlined, ~200 KB)
```

`dist/trust-tax-demo.html` is a single self-contained file. Open it from the phone's Files app, an email attachment or cloud storage, or from any static host. The layout is responsive: below 860 px the sidebar becomes a ☰ drawer, forms switch to one column and tables scroll sideways. Data is saved in the browser. If browser storage is blocked, the app keeps data in memory for the session.

## Pages

| Area | Page | Purpose |
|---|---|---|
| Home | **Home** (landing page) | Opens after sign-in. Shows a welcome with your permission level and working fund, then menu boxes for the main pages, grouped by area. Each box shows a small figure (for example the number of funds or how many years are pending approval) and a **+ New** link when you can create records. Boxes you have no access to are hidden |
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
| Administration | **User Admin** | Create and edit users. Each user has a permission level (**View / Edit / Approval & Lock**), an optional *user administrator* flag, and access to all funds or only selected ones. Only user administrators can open this page |
| | **Audit Trail** | Log of every data change, with before and after values for each field, plus user activity (sign-in/out, page views, exports, denied access). Filter by user, action, record type, fund and date, then export to CSV. Each fund, security, position, transaction and user has a **History** button that opens its audit records |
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

## Users, permissions and approval

| Capability | View | Edit | Approval & Lock |
|---|:-:|:-:|:-:|
| View all pages for assigned funds, export CSV | ✔ | ✔ | ✔ |
| Create/edit funds, securities, positions, transactions, disposals, prices, CPI | | ✔ | ✔ |
| Submit a tax year for approval | | ✔ | ✔ |
| Approve & lock or reject a tax year; reopen a locked year; change tax settings | | | ✔ |

- The three levels are cumulative. **User administrator** is a separate flag that can be given to a user at any level.
- **Fund access** limits which funds a user can see and act on. Funds outside a user's access are hidden from them.
- **Tax years go through maker-checker approval:** `Draft → Pending approval → Approved & locked`. If it is rejected, it goes back to Draft.
  - Once a year is submitted, its transactions are locked.
  - With *segregation of duties* turned on (the default), the person who approves must be different from the person who submitted.
  - Rejecting, reopening and deleting all require a reason, and the reason is recorded in the audit trail.
- **Demo sign-in:** click the user chip at the top right to act as a different demo user. Every switch is logged. Demo users:
  - `m.wong`: Approval & Lock, user administrator
  - `d.kelly`: Approval & Lock
  - `j.chen`: Edit, all funds
  - `p.shah`: Edit, SCGT and RFDT only
  - `t.nguyen`: View
  - `ext.audit`: disabled

## Database (`db/schema.sql`)

**ER diagram:** run `python3 db/build_erd.py` to generate `dist/schema-erd.html`. It is a single self-contained, interactive page built directly from `schema.sql`, so re-run it whenever the schema changes.
- Tables are coloured by schema, and relationship lines use crow's-foot ends.
- Switch between showing only key columns and showing all columns. Search, zoom and fit to screen are available.
- Tap a table to highlight its relationships and open a panel listing its columns, the tables it references and the tables that reference it.
- The page also lists every foreign key and every view, function and trigger.

Schemas: `ref` (reference data), `mst` (master data), `trn` (transactions), `tax` (parcels and results).

- `ref.entity_type`, `ref.transaction_type` (CGT event and cost base effect metadata), `ref.cgt_category`, `ref.allocation_method`, `ref.tax_setting` (effective-dated), `ref.cpi_index`
- `mst.fund` (unique fund code, VPM ID, Investran ID and Aladdin ticker), `mst.fund_financial_year`, `mst.security` (unique VPM ID, Investran ID and Aladdin BCUSIP), `mst.security_price`, `mst.position` (unique VPM ID and Investran ID, one open position per fund × security)
- `trn.txn`, `trn.txn_lot_allocation` (which parcels each disposal used)
- `tax.tax_lot` (parcel with CGT date and a snapshot of the reform market value reset), `tax.tax_lot_movement` (every change to a parcel; used for running balances)
- `tax.tax_calculation` (draft, confirmed and superseded runs), `tax.tax_calculation_loss_application`, `tax.cgt_event_line`, `tax.capital_loss_ledger` (carried-forward loss roll-forward)
- `sec.permission_level`, `sec.permission_capability`, `sec.app_user`, `sec.user_fund_access`, `sec.fn_user_can()`
- `aud.audit_log` and `aud.audit_log_field` (data changes, with before and after values), `aud.activity_log` (user activity), `aud.v_audit_trail`. Triggers prevent rows in these tables from being changed or deleted.
- `tax.tax_calculation` tracks the submit, approve, reject and reopen steps. A CHECK constraint stops the same user from submitting and approving.
- `tax.fn_holdings_asof`, `mst.fn_price_asof`, `tax.v_tax_history`, and a trigger that blocks changes to transactions in years that are pending approval or locked
