/* =====================================================================
   Trust Tax — CGT calculation system
   Database schema (Microsoft SQL Server / T-SQL)

   Layers
     1. Reference      : entity types, transaction types, CGT categories, tax settings, CPI
     2. Master data    : fund, fund_financial_year, security, security_price, position
     3. Transactions   : txn, txn_lot_allocation (disposal parcel selection)
     4. Tax lots       : tax_lot, tax_lot_movement (parcels & every change to them, incl. reform MV reset)
     5. Tax results    : cgt_event_line, tax_calculation (+ loss application, maker-checker approval), capital_loss_ledger
     6. Security/audit : app_user (VIEW / EDIT / APPROVE + admin flag), user_fund_access, audit_log (data changes),
                         activity_log (sign-in, page views, exports, access denied)

   Conventions
     - Surrogate BIGINT/INT identity keys; business IDs (fund_code, vpm_id, investran_id,
       aladdin_ticker / aladdin_bcusip) are unique alternate keys.
     - Money DECIMAL(19,4); units DECIMAL(28,10); prices DECIMAL(19,8).
     - All tables carry created_at/created_by/updated_at/updated_by.
     - Confirmed tax years are immutable: txn rows dated in a confirmed FY may not be
       inserted/updated/deleted (enforced by trg_txn_lock_confirmed_fy).
   ===================================================================== */

CREATE SCHEMA ref;
GO
CREATE SCHEMA mst;
GO
CREATE SCHEMA trn;
GO
CREATE SCHEMA tax;
GO
CREATE SCHEMA sec;
GO
CREATE SCHEMA aud;
GO

/* =====================================================================
   1. REFERENCE
   ===================================================================== */

CREATE TABLE ref.entity_type (
    entity_type_code     VARCHAR(20)   NOT NULL CONSTRAINT pk_entity_type PRIMARY KEY,  -- UNIT_TRUST, DISCRETIONARY, MIT, AMIT, SUPER, COMPANY
    description          NVARCHAR(100) NOT NULL,
    discount_class       VARCHAR(10)   NOT NULL CONSTRAINT ck_entity_discount_class CHECK (discount_class IN ('TRUST','SUPER','COMPANY')),
    reform_applies_default BIT         NOT NULL   -- 2026 CGT reform default (MIT/AMIT/SUPER excluded)
);

CREATE TABLE ref.transaction_category (
    category_code        VARCHAR(20)   NOT NULL CONSTRAINT pk_txn_category PRIMARY KEY,  -- ACQUISITION, DISPOSAL, COST_BASE_ADJ, CORPORATE_ACTION
    description          NVARCHAR(100) NOT NULL
);

CREATE TABLE ref.transaction_type (
    txn_type_code        VARCHAR(30)   NOT NULL CONSTRAINT pk_txn_type PRIMARY KEY,
    description          NVARCHAR(100) NOT NULL,
    category_code        VARCHAR(20)   NOT NULL CONSTRAINT fk_txn_type_cat REFERENCES ref.transaction_category(category_code),
    cgt_event            VARCHAR(20)   NULL,          -- A1, C2, E4, E10, G1 ...
    creates_lot          BIT NOT NULL DEFAULT 0,      -- new parcel with its own CGT date
    consumes_lot         BIT NOT NULL DEFAULT 0,      -- disposal (needs lot allocation)
    cost_base_effect     VARCHAR(10)   NULL CONSTRAINT ck_txn_type_cbe CHECK (cost_base_effect IN ('INCREASE','DECREASE','SIGNED','NONE')),
    excess_is_gain       BIT NOT NULL DEFAULT 0,      -- reduction > cost base => capital gain (G1/E4/E10)
    unit_effect          VARCHAR(10)   NULL CONSTRAINT ck_txn_type_ue CHECK (unit_effect IN ('ADD','REMOVE','RATIO','TRANSFER','NONE')),
    requires_units       BIT NOT NULL DEFAULT 0,
    requires_price       BIT NOT NULL DEFAULT 0,
    requires_amount      BIT NOT NULL DEFAULT 0,
    requires_ratio       BIT NOT NULL DEFAULT 0,
    requires_target_position BIT NOT NULL DEFAULT 0,
    help_text            NVARCHAR(1000) NULL,
    is_active            BIT NOT NULL DEFAULT 1
);

CREATE TABLE ref.cgt_category (
    cgt_category_code    VARCHAR(20)   NOT NULL CONSTRAINT pk_cgt_category PRIMARY KEY, -- DISCOUNT, NON_DISCOUNT, INDEXED, LOSS
    description          NVARCHAR(100) NOT NULL
);

CREATE TABLE ref.allocation_method (
    allocation_method_code VARCHAR(20) NOT NULL CONSTRAINT pk_alloc_method PRIMARY KEY, -- FIFO, LIFO, HIFO, MIN_TAX, SPECIFIC
    description          NVARCHAR(100) NOT NULL
);

/* Effective-dated global tax parameters (reform dates, discount rates, minimum tax, loss order) */
CREATE TABLE ref.tax_setting (
    tax_setting_id       INT IDENTITY  NOT NULL CONSTRAINT pk_tax_setting PRIMARY KEY,
    effective_from       DATE          NOT NULL,
    effective_to         DATE          NULL,
    reform_date          DATE          NOT NULL,      -- 2027-07-01 : discount -> CPI indexation
    mv_valuation_date    DATE          NOT NULL,      -- 2027-06-30 : price date for market value reset
    discount_rate_trust  DECIMAL(9,6)  NOT NULL,      -- 0.500000
    discount_rate_super  DECIMAL(9,6)  NOT NULL,      -- 0.333333
    discount_rate_company DECIMAL(9,6) NOT NULL,      -- 0.000000
    min_tax_rate         DECIMAL(9,6)  NOT NULL,      -- 0.300000 on post-reform gains
    loss_order           VARCHAR(60)   NOT NULL,      -- 'NON_DISCOUNT,INDEXED,DISCOUNT'
    index_factor_dp      TINYINT       NOT NULL DEFAULT 3,
    created_at           DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    created_by           NVARCHAR(100) NOT NULL DEFAULT SUSER_SNAME(),
    CONSTRAINT uq_tax_setting_from UNIQUE (effective_from)
);

/* ABS CPI (All groups, weighted average of eight capital cities) */
CREATE TABLE ref.cpi_index (
    quarter_code         CHAR(7)       NOT NULL CONSTRAINT pk_cpi PRIMARY KEY,  -- '2027-Q1'
    period_end_date      DATE          NOT NULL CONSTRAINT uq_cpi_period UNIQUE,
    index_value          DECIMAL(9,3)  NOT NULL,
    status               VARCHAR(10)   NOT NULL DEFAULT 'PUBLISHED' CONSTRAINT ck_cpi_status CHECK (status IN ('PUBLISHED','PROJECTED')),
    source               NVARCHAR(50)  NULL DEFAULT 'ABS 6401.0',
    created_at           DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    created_by           NVARCHAR(100) NOT NULL DEFAULT SUSER_SNAME()
);

/* =====================================================================
   2. MASTER DATA
   ===================================================================== */

CREATE TABLE mst.fund (
    fund_id              INT IDENTITY  NOT NULL CONSTRAINT pk_fund PRIMARY KEY,
    fund_code            VARCHAR(20)   NOT NULL CONSTRAINT uq_fund_code UNIQUE,
    fund_name            NVARCHAR(200) NOT NULL,
    vpm_id               VARCHAR(50)   NOT NULL CONSTRAINT uq_fund_vpm UNIQUE,
    investran_id         VARCHAR(50)   NOT NULL CONSTRAINT uq_fund_investran UNIQUE,
    aladdin_ticker       VARCHAR(50)   NOT NULL CONSTRAINT uq_fund_aladdin UNIQUE,
    entity_type_code     VARCHAR(20)   NOT NULL CONSTRAINT fk_fund_entity REFERENCES ref.entity_type(entity_type_code),
    reform_applies_override BIT        NULL,          -- NULL = use entity default
    fy_end_month         TINYINT       NOT NULL DEFAULT 6 CONSTRAINT ck_fund_fy_month CHECK (fy_end_month BETWEEN 1 AND 12),
    inception_date       DATE          NOT NULL,
    first_fy             SMALLINT      NOT NULL,      -- year in which first FY ends (2024 = FY2023-24)
    base_currency        CHAR(3)       NOT NULL DEFAULT 'AUD',
    opening_cf_capital_loss DECIMAL(19,4) NOT NULL DEFAULT 0,   -- net capital losses brought into the system
    status               VARCHAR(15)   NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_fund_status CHECK (status IN ('ACTIVE','INACTIVE','TERMINATED')),
    created_at           DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    created_by           NVARCHAR(100) NOT NULL DEFAULT SUSER_SNAME(),
    updated_at           DATETIME2(0)  NULL,
    updated_by           NVARCHAR(100) NULL
);

CREATE TABLE mst.fund_financial_year (
    fund_fy_id           INT IDENTITY  NOT NULL CONSTRAINT pk_fund_fy PRIMARY KEY,
    fund_id              INT           NOT NULL CONSTRAINT fk_fy_fund REFERENCES mst.fund(fund_id),
    fy                   SMALLINT      NOT NULL,      -- year the FY ends
    fy_label             VARCHAR(12)   NOT NULL,      -- 'FY2025-26'
    start_date           DATE          NOT NULL,
    end_date             DATE          NOT NULL,
    status               VARCHAR(20)   NOT NULL DEFAULT 'OPEN' CONSTRAINT ck_fy_status CHECK (status IN ('OPEN','PENDING_APPROVAL','CONFIRMED')),
    created_at           DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    created_by           NVARCHAR(100) NOT NULL DEFAULT SUSER_SNAME(),
    CONSTRAINT uq_fund_fy UNIQUE (fund_id, fy),
    CONSTRAINT ck_fy_dates CHECK (end_date > start_date)
);

CREATE TABLE mst.security (
    security_id          INT IDENTITY  NOT NULL CONSTRAINT pk_security PRIMARY KEY,
    security_name        NVARCHAR(200) NOT NULL,
    ticker               VARCHAR(30)   NOT NULL,
    vpm_id               VARCHAR(50)   NOT NULL CONSTRAINT uq_sec_vpm UNIQUE,
    investran_id         VARCHAR(50)   NOT NULL CONSTRAINT uq_sec_investran UNIQUE,
    aladdin_bcusip       CHAR(9)       NOT NULL CONSTRAINT uq_sec_bcusip UNIQUE,
    isin                 CHAR(12)      NULL,
    asset_class          VARCHAR(30)   NOT NULL,      -- Equity, Fund, Fixed Income, Private Equity, Property
    security_type        VARCHAR(30)   NOT NULL,      -- Ordinary Share, ETF Unit, Unit Trust, Stapled, Bond, PE Fund Interest, Option/Right
    currency             CHAR(3)       NOT NULL DEFAULT 'AUD',
    exchange             VARCHAR(10)   NULL,
    is_amit              BIT           NOT NULL DEFAULT 0,  -- issuer issues AMMA statements
    status               VARCHAR(15)   NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_sec_status CHECK (status IN ('ACTIVE','DELISTED','INACTIVE')),
    created_at           DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    created_by           NVARCHAR(100) NOT NULL DEFAULT SUSER_SNAME(),
    updated_at           DATETIME2(0)  NULL,
    updated_by           NVARCHAR(100) NULL
);
CREATE UNIQUE INDEX ux_sec_isin ON mst.security(isin) WHERE isin IS NOT NULL;

/* Market values: one price per security per date (holdings use latest price <= as-at date) */
CREATE TABLE mst.security_price (
    security_id          INT           NOT NULL CONSTRAINT fk_px_sec REFERENCES mst.security(security_id),
    price_date           DATE          NOT NULL,
    price                DECIMAL(19,8) NOT NULL CONSTRAINT ck_px_nonneg CHECK (price >= 0),
    price_source         VARCHAR(30)   NOT NULL DEFAULT 'MANUAL',   -- MANUAL, ALADDIN, EXCHANGE, FUND_MANAGER
    created_at           DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    created_by           NVARCHAR(100) NOT NULL DEFAULT SUSER_SNAME(),
    CONSTRAINT pk_security_price PRIMARY KEY (security_id, price_date)
);

/* A position is a fund x security holding. Units & parcels come from transactions. */
CREATE TABLE mst.position (
    position_id          INT IDENTITY  NOT NULL CONSTRAINT pk_position PRIMARY KEY,
    position_code        VARCHAR(30)   NOT NULL CONSTRAINT uq_position_code UNIQUE,  -- 'POS0001'
    position_name        NVARCHAR(200) NOT NULL,
    vpm_id               VARCHAR(50)   NOT NULL CONSTRAINT uq_pos_vpm UNIQUE,
    investran_id         VARCHAR(50)   NOT NULL CONSTRAINT uq_pos_investran UNIQUE,
    fund_id              INT           NOT NULL CONSTRAINT fk_pos_fund REFERENCES mst.fund(fund_id),
    security_id          INT           NOT NULL CONSTRAINT fk_pos_sec REFERENCES mst.security(security_id),
    open_date            DATE          NOT NULL,
    close_date           DATE          NULL,
    status               VARCHAR(10)   NOT NULL DEFAULT 'OPEN' CONSTRAINT ck_pos_status CHECK (status IN ('OPEN','CLOSED')),
    created_at           DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    created_by           NVARCHAR(100) NOT NULL DEFAULT SUSER_SNAME(),
    updated_at           DATETIME2(0)  NULL,
    updated_by           NVARCHAR(100) NULL
);
-- only one OPEN position per fund/security
CREATE UNIQUE INDEX ux_pos_open ON mst.position(fund_id, security_id) WHERE status = 'OPEN';

/* =====================================================================
   3. TRANSACTIONS
   ===================================================================== */

CREATE TABLE trn.txn (
    txn_id               BIGINT IDENTITY NOT NULL CONSTRAINT pk_txn PRIMARY KEY,
    txn_code             VARCHAR(30)   NOT NULL CONSTRAINT uq_txn_code UNIQUE,      -- 'TXN000001'
    fund_id              INT           NOT NULL CONSTRAINT fk_txn_fund REFERENCES mst.fund(fund_id),
    position_id          INT           NOT NULL CONSTRAINT fk_txn_pos REFERENCES mst.position(position_id),
    txn_type_code        VARCHAR(30)   NOT NULL CONSTRAINT fk_txn_type REFERENCES ref.transaction_type(txn_type_code),
    trade_date           DATE          NOT NULL,      -- CGT event / contract date
    settle_date          DATE          NULL,
    sequence_no          INT           NOT NULL DEFAULT 0, -- ordering within same trade date
    units                DECIMAL(28,10) NULL,
    price                DECIMAL(19,8) NULL,
    fees                 DECIMAL(19,4) NOT NULL DEFAULT 0,  -- brokerage / incidental costs (cost base element 2)
    amount               DECIMAL(19,4) NULL,          -- cost base adjustments (RoC, AMIT, capital call ...)
    ratio                DECIMAL(19,10) NULL,         -- bonus / split / consolidation / demerger / scrip
    cost_base_pct        DECIMAL(9,6)  NULL,          -- demerger: % of cost base allocated to new entity
    target_position_id   INT           NULL CONSTRAINT fk_txn_target_pos REFERENCES mst.position(position_id),
    cgt_date_override    DATE          NULL,          -- acquisitions: inherited CGT date (rollover / in-specie)
    allocation_method_code VARCHAR(20) NULL CONSTRAINT fk_txn_alloc REFERENCES ref.allocation_method(allocation_method_code),
    reference            NVARCHAR(100) NULL,          -- contract note / AMMA / CA reference
    comments             NVARCHAR(500) NULL,
    source_system        VARCHAR(20)   NOT NULL DEFAULT 'MANUAL',  -- MANUAL, ALADDIN, INVESTRAN, DISPOSAL_WIZARD
    source_ref           VARCHAR(100)  NULL,
    status               VARCHAR(10)   NOT NULL DEFAULT 'POSTED' CONSTRAINT ck_txn_status CHECK (status IN ('DRAFT','POSTED','CANCELLED')),
    created_at           DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    created_by           NVARCHAR(100) NOT NULL DEFAULT SUSER_SNAME(),
    updated_at           DATETIME2(0)  NULL,
    updated_by           NVARCHAR(100) NULL,
    CONSTRAINT ck_txn_units_pos  CHECK (units IS NULL OR units > 0),
    CONSTRAINT ck_txn_target     CHECK (target_position_id IS NULL OR target_position_id <> position_id)
);
CREATE INDEX ix_txn_fund_date ON trn.txn(fund_id, trade_date, sequence_no) INCLUDE (position_id, txn_type_code, status);
CREATE INDEX ix_txn_position  ON trn.txn(position_id, trade_date);

/* Disposal parcel selection (FIFO / LIFO / HIFO / most tax-effective / specific ID) */
CREATE TABLE trn.txn_lot_allocation (
    txn_id               BIGINT        NOT NULL CONSTRAINT fk_alloc_txn REFERENCES trn.txn(txn_id) ON DELETE CASCADE,
    tax_lot_id           BIGINT        NOT NULL,      -- FK added after tax.tax_lot
    units                DECIMAL(28,10) NOT NULL CONSTRAINT ck_alloc_units CHECK (units > 0),
    proceeds_allocated   DECIMAL(19,4) NULL,
    CONSTRAINT pk_txn_lot_alloc PRIMARY KEY (txn_id, tax_lot_id)
);

/* =====================================================================
   4. TAX LOTS (parcels)
   Built by the CGT engine by replaying txn in date order. Each acquisition
   creates a lot with its own CGT acquisition date; rollovers create lots
   that inherit CGT date / cost base from the source lot.
   ===================================================================== */

CREATE TABLE tax.tax_lot (
    tax_lot_id           BIGINT IDENTITY NOT NULL CONSTRAINT pk_tax_lot PRIMARY KEY,
    lot_code             VARCHAR(60)   NOT NULL CONSTRAINT uq_lot_code UNIQUE,   -- e.g. 'TXN000001' or 'TXN000050:TXN000001'
    fund_id              INT           NOT NULL CONSTRAINT fk_lot_fund REFERENCES mst.fund(fund_id),
    position_id          INT           NOT NULL CONSTRAINT fk_lot_pos REFERENCES mst.position(position_id),
    source_txn_id        BIGINT        NOT NULL CONSTRAINT fk_lot_src_txn REFERENCES trn.txn(txn_id),
    parent_tax_lot_id    BIGINT        NULL CONSTRAINT fk_lot_parent REFERENCES tax.tax_lot(tax_lot_id),  -- demerger / scrip rollover
    cgt_acquisition_date DATE          NOT NULL,
    original_units       DECIMAL(28,10) NOT NULL,
    original_cost_base   DECIMAL(19,4) NOT NULL,
    -- current state (maintained by engine; history in tax_lot_movement)
    units_open           DECIMAL(28,10) NOT NULL,
    cost_base            DECIMAL(19,4) NOT NULL,      -- post-reset: market value based cost base
    reduced_cost_base    DECIMAL(19,4) NOT NULL,
    index_base_date      DATE          NULL,          -- CPI base date (reform date or post-reform acquisition date)
    -- market value method (2026 reform) snapshot at reform date
    reform_reset_flag    BIT           NOT NULL DEFAULT 0,
    reform_mv_price      DECIMAL(19,8) NULL,
    reform_mv_price_date DATE          NULL,
    reform_mv            DECIMAL(19,4) NULL,          -- deemed reacquisition cost (remaining units)
    pre_reform_cost_base DECIMAL(19,4) NULL,          -- original cost base frozen at reset (remaining units)
    status               VARCHAR(10)   NOT NULL DEFAULT 'OPEN' CONSTRAINT ck_lot_status CHECK (status IN ('OPEN','CLOSED')),
    engine_run_id        BIGINT        NULL,
    created_at           DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE INDEX ix_lot_pos_open ON tax.tax_lot(position_id, status, cgt_acquisition_date);

ALTER TABLE trn.txn_lot_allocation ADD CONSTRAINT fk_alloc_lot FOREIGN KEY (tax_lot_id) REFERENCES tax.tax_lot(tax_lot_id);

/* Every change to a lot: acquisition, disposal slice, cost base adjustment, split, reform reset ... */
CREATE TABLE tax.tax_lot_movement (
    movement_id          BIGINT IDENTITY NOT NULL CONSTRAINT pk_lot_mvmt PRIMARY KEY,
    tax_lot_id           BIGINT        NOT NULL CONSTRAINT fk_mvmt_lot REFERENCES tax.tax_lot(tax_lot_id),
    txn_id               BIGINT        NULL CONSTRAINT fk_mvmt_txn REFERENCES trn.txn(txn_id),   -- NULL for REFORM_RESET
    movement_date        DATE          NOT NULL,
    movement_type        VARCHAR(20)   NOT NULL CONSTRAINT ck_mvmt_type CHECK (movement_type IN
                         ('ACQUIRE','DISPOSE','CB_INCREASE','CB_DECREASE','RATIO','ROLLOVER_OUT','ROLLOVER_IN','REFORM_RESET')),
    units_delta          DECIMAL(28,10) NOT NULL DEFAULT 0,
    cost_base_delta      DECIMAL(19,4) NOT NULL DEFAULT 0,
    units_after          DECIMAL(28,10) NOT NULL,
    cost_base_after      DECIMAL(19,4) NOT NULL,
    engine_run_id        BIGINT        NULL
);
CREATE INDEX ix_mvmt_lot ON tax.tax_lot_movement(tax_lot_id, movement_date);

/* =====================================================================
   6a. USERS & PERMISSIONS (defined before tax results, which reference users)
   Permission levels are hierarchical: VIEW < EDIT < APPROVE ("Approval & Lock").
   is_admin is independent and grants user administration.
   ===================================================================== */

CREATE TABLE sec.permission_level (
    permission_code      VARCHAR(10)   NOT NULL CONSTRAINT pk_perm PRIMARY KEY,   -- VIEW, EDIT, APPROVE
    description          NVARCHAR(100) NOT NULL,
    rank_no              TINYINT       NOT NULL CONSTRAINT uq_perm_rank UNIQUE    -- 1,2,3 — higher includes lower
);

/* Capability matrix — the application checks capability_code, never the level name directly */
CREATE TABLE sec.permission_capability (
    permission_code      VARCHAR(10)   NOT NULL CONSTRAINT fk_pc_perm REFERENCES sec.permission_level(permission_code),
    capability_code      VARCHAR(40)   NOT NULL,   -- e.g. TXN_EDIT, TAX_SUBMIT, TAX_APPROVE_LOCK, TAX_REOPEN, SETTINGS_EDIT
    CONSTRAINT pk_perm_cap PRIMARY KEY (permission_code, capability_code)
);

CREATE TABLE sec.app_user (
    user_id              INT IDENTITY  NOT NULL CONSTRAINT pk_app_user PRIMARY KEY,
    user_code            VARCHAR(20)   NOT NULL CONSTRAINT uq_user_code UNIQUE,    -- 'USR001'
    username             VARCHAR(100)  NOT NULL CONSTRAINT uq_username UNIQUE,     -- SSO principal
    full_name            NVARCHAR(200) NOT NULL,
    email                NVARCHAR(200) NOT NULL CONSTRAINT uq_user_email UNIQUE,
    job_title            NVARCHAR(100) NULL,
    permission_code      VARCHAR(10)   NOT NULL CONSTRAINT fk_user_perm REFERENCES sec.permission_level(permission_code),
    is_admin             BIT           NOT NULL DEFAULT 0,
    all_funds            BIT           NOT NULL DEFAULT 1,      -- 0 => restricted to sec.user_fund_access
    status               VARCHAR(10)   NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_user_status CHECK (status IN ('ACTIVE','DISABLED')),
    last_login_at        DATETIME2(0)  NULL,
    created_at           DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    created_by           NVARCHAR(100) NOT NULL DEFAULT SUSER_SNAME(),
    updated_at           DATETIME2(0)  NULL,
    updated_by           NVARCHAR(100) NULL
);

CREATE TABLE sec.user_fund_access (
    user_id              INT           NOT NULL CONSTRAINT fk_ufa_user REFERENCES sec.app_user(user_id) ON DELETE CASCADE,
    fund_id              INT           NOT NULL CONSTRAINT fk_ufa_fund REFERENCES mst.fund(fund_id),
    granted_at           DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    granted_by           NVARCHAR(100) NOT NULL DEFAULT SUSER_SNAME(),
    CONSTRAINT pk_user_fund_access PRIMARY KEY (user_id, fund_id)
);
GO

/* Effective permission of a user on a fund (NULL fund = global check) */
CREATE OR ALTER FUNCTION sec.fn_user_can (@user_id INT, @fund_id INT, @need VARCHAR(10))
RETURNS BIT AS
BEGIN
    DECLARE @ok BIT = 0;
    SELECT @ok = 1
    FROM sec.app_user u
    JOIN sec.permission_level have ON have.permission_code = u.permission_code
    JOIN sec.permission_level req  ON req.permission_code  = @need
    WHERE u.user_id = @user_id AND u.status = 'ACTIVE' AND have.rank_no >= req.rank_no
      AND (@fund_id IS NULL OR u.all_funds = 1
           OR EXISTS (SELECT 1 FROM sec.user_fund_access a WHERE a.user_id = u.user_id AND a.fund_id = @fund_id));
    RETURN @ok;
END;
GO

/* =====================================================================
   5. TAX RESULTS
   ===================================================================== */

/* Header for each annual calculation (draft runs + confirmed snapshot) */
CREATE TABLE tax.tax_calculation (
    tax_calc_id          BIGINT IDENTITY NOT NULL CONSTRAINT pk_tax_calc PRIMARY KEY,
    fund_id              INT           NOT NULL CONSTRAINT fk_calc_fund REFERENCES mst.fund(fund_id),
    fund_fy_id           INT           NOT NULL CONSTRAINT fk_calc_fy REFERENCES mst.fund_financial_year(fund_fy_id),
    tax_setting_id       INT           NOT NULL CONSTRAINT fk_calc_setting REFERENCES ref.tax_setting(tax_setting_id),
    -- maker-checker: DRAFT -> PENDING_APPROVAL -> CONFIRMED (approved & locked) | REJECTED | WITHDRAWN; CONFIRMED -> SUPERSEDED on reopen
    calc_status          VARCHAR(20)   NOT NULL DEFAULT 'DRAFT' CONSTRAINT ck_calc_status CHECK (calc_status IN ('DRAFT','PENDING_APPROVAL','CONFIRMED','REJECTED','WITHDRAWN','SUPERSEDED')),
    calc_method          VARCHAR(20)   NOT NULL CONSTRAINT ck_calc_method CHECK (calc_method IN ('DISCOUNT','REFORM_MV')),  -- discount method / reform market value method
    reform_applies       BIT           NOT NULL,
    discount_rate        DECIMAL(9,6)  NOT NULL,
    -- gross gains by category
    gross_discount_gain  DECIMAL(19,4) NOT NULL DEFAULT 0,
    gross_non_discount_gain DECIMAL(19,4) NOT NULL DEFAULT 0,
    gross_indexed_gain   DECIMAL(19,4) NOT NULL DEFAULT 0,
    current_year_loss    DECIMAL(19,4) NOT NULL DEFAULT 0,
    -- loss application
    opening_cf_loss      DECIMAL(19,4) NOT NULL DEFAULT 0,
    opening_cf_source_calc_id BIGINT   NULL CONSTRAINT fk_calc_prior REFERENCES tax.tax_calculation(tax_calc_id),
    current_loss_used    DECIMAL(19,4) NOT NULL DEFAULT 0,
    cf_loss_used         DECIMAL(19,4) NOT NULL DEFAULT 0,
    discount_applied     DECIMAL(19,4) NOT NULL DEFAULT 0,
    net_capital_gain     DECIMAL(19,4) NOT NULL DEFAULT 0,
    closing_cf_loss      DECIMAL(19,4) NOT NULL DEFAULT 0,   -- becomes next FY opening_cf_loss
    min_tax_base         DECIMAL(19,4) NOT NULL DEFAULT 0,   -- post-reform indexed gains after losses
    min_tax_amount       DECIMAL(19,4) NOT NULL DEFAULT 0,
    warnings             NVARCHAR(MAX) NULL,                 -- JSON array
    calculated_at        DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    calculated_by_user_id INT          NULL CONSTRAINT fk_calc_calc_user REFERENCES sec.app_user(user_id),
    submitted_at         DATETIME2(0)  NULL,
    submitted_by_user_id INT           NULL CONSTRAINT fk_calc_sub_user REFERENCES sec.app_user(user_id),   -- maker (EDIT+)
    confirmed_at         DATETIME2(0)  NULL,
    confirmed_by_user_id INT           NULL CONSTRAINT fk_calc_conf_user REFERENCES sec.app_user(user_id),  -- checker (APPROVE)
    rejected_at          DATETIME2(0)  NULL,
    rejected_by_user_id  INT           NULL CONSTRAINT fk_calc_rej_user REFERENCES sec.app_user(user_id),
    reject_reason        NVARCHAR(500) NULL,
    reopened_at          DATETIME2(0)  NULL,
    reopened_by_user_id  INT           NULL CONSTRAINT fk_calc_reo_user REFERENCES sec.app_user(user_id),
    reopen_reason        NVARCHAR(500) NULL,
    CONSTRAINT ck_calc_submit  CHECK (calc_status NOT IN ('PENDING_APPROVAL','CONFIRMED') OR (submitted_at IS NOT NULL AND submitted_by_user_id IS NOT NULL)),
    CONSTRAINT ck_calc_confirm CHECK (calc_status <> 'CONFIRMED' OR (confirmed_at IS NOT NULL AND confirmed_by_user_id IS NOT NULL)),
    CONSTRAINT ck_calc_reject  CHECK (calc_status <> 'REJECTED' OR reject_reason IS NOT NULL),
    -- segregation of duties: approver must differ from submitter
    CONSTRAINT ck_calc_sod     CHECK (confirmed_by_user_id IS NULL OR confirmed_by_user_id <> submitted_by_user_id)
);
-- at most one live (pending or confirmed) calculation per fund FY
CREATE UNIQUE INDEX ux_calc_live ON tax.tax_calculation(fund_fy_id) WHERE calc_status IN ('PENDING_APPROVAL','CONFIRMED');

/* Loss application per bucket (method statement) */
CREATE TABLE tax.tax_calculation_loss_application (
    tax_calc_id          BIGINT        NOT NULL CONSTRAINT fk_la_calc REFERENCES tax.tax_calculation(tax_calc_id) ON DELETE CASCADE,
    apply_order          TINYINT       NOT NULL,
    cgt_category_code    VARCHAR(20)   NOT NULL CONSTRAINT fk_la_cat REFERENCES ref.cgt_category(cgt_category_code),
    gross_gain           DECIMAL(19,4) NOT NULL,
    current_loss_applied DECIMAL(19,4) NOT NULL,
    cf_loss_applied      DECIMAL(19,4) NOT NULL,
    remaining_gain       DECIMAL(19,4) NOT NULL,
    CONSTRAINT pk_loss_app PRIMARY KEY (tax_calc_id, apply_order)
);

/* Realised CGT event lines (one per parcel slice / segment). Snapshot rows belong to a calculation. */
CREATE TABLE tax.cgt_event_line (
    cgt_line_id          BIGINT IDENTITY NOT NULL CONSTRAINT pk_cgt_line PRIMARY KEY,
    tax_calc_id          BIGINT        NOT NULL CONSTRAINT fk_line_calc REFERENCES tax.tax_calculation(tax_calc_id) ON DELETE CASCADE,
    fund_id              INT           NOT NULL CONSTRAINT fk_line_fund REFERENCES mst.fund(fund_id),
    txn_id               BIGINT        NOT NULL CONSTRAINT fk_line_txn REFERENCES trn.txn(txn_id),
    position_id          INT           NOT NULL CONSTRAINT fk_line_pos REFERENCES mst.position(position_id),
    tax_lot_id           BIGINT        NULL CONSTRAINT fk_line_lot REFERENCES tax.tax_lot(tax_lot_id),
    event_date           DATE          NOT NULL,
    cgt_event            VARCHAR(20)   NOT NULL,          -- A1, C2, E4, E10, G1
    cgt_acquisition_date DATE          NOT NULL,
    segment              VARCHAR(15)   NOT NULL CONSTRAINT ck_line_segment CHECK (segment IN ('FULL','PRE-REFORM','POST-REFORM','EXCESS')),
    units                DECIMAL(28,10) NOT NULL DEFAULT 0,
    capital_proceeds     DECIMAL(19,4) NOT NULL,          -- PRE-REFORM segment: market value at reform date
    cost_base            DECIMAL(19,4) NOT NULL,
    index_factor         DECIMAL(9,3)  NULL,
    indexed_cost_base    DECIMAL(19,4) NULL,
    cpi_from_quarter     CHAR(7)       NULL CONSTRAINT fk_line_cpi_from REFERENCES ref.cpi_index(quarter_code),
    cpi_to_quarter       CHAR(7)       NULL CONSTRAINT fk_line_cpi_to REFERENCES ref.cpi_index(quarter_code),
    gain_loss            DECIMAL(19,4) NOT NULL,          -- positive gain / negative loss
    cgt_category_code    VARCHAR(20)   NOT NULL CONSTRAINT fk_line_cat REFERENCES ref.cgt_category(cgt_category_code),
    held_over_12m        BIT           NOT NULL,
    note                 NVARCHAR(200) NULL
);
CREATE INDEX ix_line_calc ON tax.cgt_event_line(tax_calc_id, event_date);

/* Carried-forward capital loss ledger (one row per confirmed FY; drives next year's opening balance) */
CREATE TABLE tax.capital_loss_ledger (
    fund_id              INT           NOT NULL CONSTRAINT fk_cll_fund REFERENCES mst.fund(fund_id),
    fy                   SMALLINT      NOT NULL,
    tax_calc_id          BIGINT        NOT NULL CONSTRAINT fk_cll_calc REFERENCES tax.tax_calculation(tax_calc_id),
    opening_balance      DECIMAL(19,4) NOT NULL,
    current_year_loss    DECIMAL(19,4) NOT NULL,
    used                 DECIMAL(19,4) NOT NULL,
    closing_balance      DECIMAL(19,4) NOT NULL,
    CONSTRAINT pk_cll PRIMARY KEY (fund_id, fy),
    CONSTRAINT ck_cll_roll CHECK (closing_balance = opening_balance + current_year_loss - used)
);
GO

/* =====================================================================
   VIEWS
   ===================================================================== */

/* Latest price on or before a date — use with CROSS APPLY in holdings queries */
CREATE OR ALTER FUNCTION mst.fn_price_asof (@security_id INT, @asof DATE)
RETURNS TABLE AS RETURN
    SELECT TOP (1) price, price_date, price_source
    FROM mst.security_price
    WHERE security_id = @security_id AND price_date <= @asof
    ORDER BY price_date DESC;
GO

/* Holdings as at a date: running unit balance from lot movements + latest available price */
CREATE OR ALTER FUNCTION tax.fn_holdings_asof (@fund_id INT, @asof DATE)
RETURNS TABLE AS RETURN
    WITH bal AS (
        SELECT l.position_id,
               SUM(m.units_delta)     AS units,
               SUM(m.cost_base_delta) AS cost_base,
               COUNT(DISTINCT CASE WHEN m.units_delta <> 0 THEN l.tax_lot_id END) AS lots
        FROM tax.tax_lot l
        JOIN tax.tax_lot_movement m ON m.tax_lot_id = l.tax_lot_id
        WHERE l.fund_id = @fund_id AND m.movement_date <= @asof
        GROUP BY l.position_id
        HAVING SUM(m.units_delta) > 0
    )
    SELECT p.position_id, p.position_code, p.position_name, s.security_id, s.ticker, s.aladdin_bcusip,
           b.units, b.cost_base, px.price, px.price_date,
           CAST(b.units * px.price AS DECIMAL(19,4))               AS market_value,
           CAST(b.units * px.price - b.cost_base AS DECIMAL(19,4)) AS unrealised_gain
    FROM bal b
    JOIN mst.position p ON p.position_id = b.position_id
    JOIN mst.security s ON s.security_id = p.security_id
    OUTER APPLY mst.fn_price_asof(s.security_id, @asof) px;
GO

CREATE OR ALTER VIEW tax.v_tax_history AS
    SELECT f.fund_code, f.fund_name, fy.fy, fy.fy_label, fy.start_date, fy.end_date,
           c.tax_calc_id, c.calc_method,
           c.gross_discount_gain + c.gross_non_discount_gain + c.gross_indexed_gain AS gross_gain,
           c.current_year_loss, c.opening_cf_loss, c.cf_loss_used, c.discount_applied,
           c.net_capital_gain, c.closing_cf_loss, c.min_tax_amount,
           c.submitted_at, su.username AS submitted_by, c.confirmed_at, cu.username AS approved_by
    FROM tax.tax_calculation c
    JOIN mst.fund f                 ON f.fund_id = c.fund_id
    JOIN mst.fund_financial_year fy ON fy.fund_fy_id = c.fund_fy_id
    LEFT JOIN sec.app_user su       ON su.user_id = c.submitted_by_user_id
    LEFT JOIN sec.app_user cu       ON cu.user_id = c.confirmed_by_user_id
    WHERE c.calc_status = 'CONFIRMED';
GO

/* =====================================================================
   6b. AUDIT TRAIL (append-only)
   audit_log    : every data change, with field-level before/after
   activity_log : user activity — LOGIN, LOGOUT, PAGE_VIEW, EXPORT, ACCESS_DENIED
   Both are insert-only: UPDATE/DELETE are blocked by triggers and should also be DENYed to the app role.
   ===================================================================== */

CREATE TABLE aud.audit_log (
    audit_id             BIGINT IDENTITY NOT NULL CONSTRAINT pk_audit PRIMARY KEY,
    event_ts             DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
    user_id              INT           NULL CONSTRAINT fk_audit_user REFERENCES sec.app_user(user_id),
    username             VARCHAR(100)  NOT NULL,         -- denormalised: survives user rename
    action               VARCHAR(30)   NOT NULL CONSTRAINT ck_audit_action CHECK (action IN
                         ('CREATE','UPDATE','DELETE','SUBMIT','APPROVE_LOCK','REJECT','WITHDRAW','REOPEN','PERMISSION_CHANGE')),
    entity_type          VARCHAR(40)   NOT NULL,         -- Fund, Security, Position, Transaction, Price, CPI, TaxCalculation, User, Settings
    entity_key           VARCHAR(100)  NOT NULL,         -- business id e.g. 'TXN000123', 'FND0001/2026'
    fund_id              INT           NULL CONSTRAINT fk_audit_fund REFERENCES mst.fund(fund_id),
    summary              NVARCHAR(500) NOT NULL,
    reason               NVARCHAR(500) NULL,             -- mandatory for DELETE / REJECT / REOPEN in the app
    before_json          NVARCHAR(MAX) NULL,
    after_json           NVARCHAR(MAX) NULL,
    client_ip            VARCHAR(45)   NULL,
    session_id           VARCHAR(64)   NULL
);
CREATE INDEX ix_audit_entity ON aud.audit_log(entity_type, entity_key, event_ts);
CREATE INDEX ix_audit_user   ON aud.audit_log(user_id, event_ts);
CREATE INDEX ix_audit_fund   ON aud.audit_log(fund_id, event_ts);

/* Field-level changes for UPDATE events */
CREATE TABLE aud.audit_log_field (
    audit_id             BIGINT        NOT NULL CONSTRAINT fk_alf_audit REFERENCES aud.audit_log(audit_id),
    field_name           VARCHAR(100)  NOT NULL,
    old_value            NVARCHAR(4000) NULL,
    new_value            NVARCHAR(4000) NULL,
    CONSTRAINT pk_audit_field PRIMARY KEY (audit_id, field_name)
);

CREATE TABLE aud.activity_log (
    activity_id          BIGINT IDENTITY NOT NULL CONSTRAINT pk_activity PRIMARY KEY,
    event_ts             DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
    user_id              INT           NULL CONSTRAINT fk_act_user REFERENCES sec.app_user(user_id),
    username             VARCHAR(100)  NOT NULL,
    action               VARCHAR(20)   NOT NULL CONSTRAINT ck_act_action CHECK (action IN ('LOGIN','LOGOUT','LOGIN_FAILED','PAGE_VIEW','EXPORT','ACCESS_DENIED')),
    target               VARCHAR(200)  NULL,             -- page route / export name
    fund_id              INT           NULL CONSTRAINT fk_act_fund REFERENCES mst.fund(fund_id),
    detail               NVARCHAR(500) NULL,
    client_ip            VARCHAR(45)   NULL,
    user_agent           NVARCHAR(300) NULL,
    session_id           VARCHAR(64)   NULL
);
CREATE INDEX ix_act_user ON aud.activity_log(user_id, event_ts);
CREATE INDEX ix_act_ts   ON aud.activity_log(event_ts) INCLUDE (action);
GO

CREATE OR ALTER TRIGGER aud.trg_audit_log_immutable ON aud.audit_log INSTEAD OF UPDATE, DELETE AS
    THROW 50010, 'audit_log is append-only.', 1;
GO
CREATE OR ALTER TRIGGER aud.trg_audit_field_immutable ON aud.audit_log_field INSTEAD OF UPDATE, DELETE AS
    THROW 50011, 'audit_log_field is append-only.', 1;
GO
CREATE OR ALTER TRIGGER aud.trg_activity_log_immutable ON aud.activity_log INSTEAD OF UPDATE, DELETE AS
    THROW 50012, 'activity_log is append-only.', 1;
GO

/* Combined audit view for the Audit Trail page */
CREATE OR ALTER VIEW aud.v_audit_trail AS
    SELECT 'DATA' AS category, audit_id AS event_id, event_ts, user_id, username, action, entity_type, entity_key, fund_id, summary
    FROM aud.audit_log
    UNION ALL
    SELECT 'ACTIVITY', activity_id, event_ts, user_id, username, action, 'Session/Page', target, fund_id, detail
    FROM aud.activity_log;
GO

/* =====================================================================
   LOCK: no transaction changes inside a confirmed financial year
   ===================================================================== */
CREATE OR ALTER TRIGGER trn.trg_txn_lock_confirmed_fy ON trn.txn
AFTER INSERT, UPDATE, DELETE AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (
        SELECT 1
        FROM (SELECT fund_id, trade_date FROM inserted UNION ALL SELECT fund_id, trade_date FROM deleted) x
        JOIN mst.fund_financial_year fy
          ON fy.fund_id = x.fund_id AND fy.status IN ('PENDING_APPROVAL','CONFIRMED') AND fy.end_date >= x.trade_date
    )
    BEGIN
        THROW 50001, 'Transaction date falls in (or before) a financial year that is pending approval or approved & locked.', 1;
    END
END;
GO

/* =====================================================================
   SEED REFERENCE DATA
   ===================================================================== */
INSERT INTO ref.entity_type VALUES
 ('UNIT_TRUST',   N'Unit Trust (non-MIT)',            'TRUST',   1),
 ('DISCRETIONARY',N'Discretionary / Family Trust',    'TRUST',   1),
 ('MIT',          N'Managed Investment Trust',        'TRUST',   0),
 ('AMIT',         N'Attribution MIT',                 'TRUST',   0),
 ('SUPER',        N'Complying Superannuation Fund',   'SUPER',   0),
 ('COMPANY',      N'Company / Corporate Unit Trust',  'COMPANY', 0);

INSERT INTO ref.transaction_category VALUES
 ('ACQUISITION', N'Acquisition'), ('DISPOSAL', N'Disposal'),
 ('COST_BASE_ADJ', N'Cost Base Adjustment'), ('CORPORATE_ACTION', N'Corporate Action');

INSERT INTO ref.transaction_type
 (txn_type_code, description, category_code, cgt_event, creates_lot, consumes_lot, cost_base_effect, excess_is_gain, unit_effect,
  requires_units, requires_price, requires_amount, requires_ratio, requires_target_position, help_text) VALUES
 ('PURCHASE',          N'Purchase',                              'ACQUISITION',     NULL,   1,0,'NONE',    0,'ADD',     1,1,0,0,0, N'New parcel. Cost base = consideration + incidental costs.'),
 ('DRP',               N'Distribution / Dividend Reinvestment',  'ACQUISITION',     NULL,   1,0,'NONE',    0,'ADD',     1,1,0,0,0, N'New parcel at issue date.'),
 ('RIGHTS_EXERCISE',   N'Rights / Option Exercise',              'ACQUISITION',     NULL,   1,0,'NONE',    0,'ADD',     1,1,0,0,0, N'New parcel at exercise date (s130-40).'),
 ('TRANSFER_IN',       N'In-specie Transfer In',                 'ACQUISITION',     NULL,   1,0,'NONE',    0,'ADD',     1,1,0,0,0, N'Cost base = market value; CGT date may be inherited.'),
 ('SALE',              N'Sale',                                  'DISPOSAL',        'A1',   0,1,'NONE',    0,'REMOVE',  1,1,0,0,0, N'CGT event A1.'),
 ('REDEMPTION',        N'Redemption',                            'DISPOSAL',        'C2',   0,1,'NONE',    0,'REMOVE',  1,1,0,0,0, N'CGT event C2.'),
 ('TRANSFER_OUT',      N'In-specie Transfer Out',                'DISPOSAL',        'A1',   0,1,'NONE',    0,'REMOVE',  1,1,0,0,0, N'Market value substitution.'),
 ('WRITE_OFF',         N'Worthless / Write-off',                 'DISPOSAL',        'C1/C2',0,1,'NONE',    0,'REMOVE',  1,0,0,0,0, N'Nil proceeds; capital loss = reduced cost base.'),
 ('RETURN_OF_CAPITAL', N'Return of Capital',                     'COST_BASE_ADJ',   'G1',   0,0,'DECREASE',1,'NONE',    0,0,1,0,0, N'Reduces cost base; excess = capital gain.'),
 ('TAX_DEFERRED',      N'Tax-deferred Distribution (non-AMIT)',  'COST_BASE_ADJ',   'E4',   0,0,'DECREASE',1,'NONE',    0,0,1,0,0, N'Reduces cost base; excess = capital gain.'),
 ('AMIT_CB_DECREASE',  N'AMIT Cost Base Net Decrease',           'COST_BASE_ADJ',   'E10',  0,0,'DECREASE',1,'NONE',    0,0,1,0,0, N'AMMA cost base net amount – excess.'),
 ('AMIT_CB_INCREASE',  N'AMIT Cost Base Net Increase',           'COST_BASE_ADJ',   NULL,   0,0,'INCREASE',0,'NONE',    0,0,1,0,0, N'AMMA cost base net amount – shortfall.'),
 ('CAPITAL_CALL',      N'Capital Call / Instalment',             'COST_BASE_ADJ',   NULL,   0,0,'INCREASE',0,'NONE',    0,0,1,0,0, N'Further capital paid on units held.'),
 ('COST_BASE_ADJ',     N'Cost Base Adjustment (Other)',          'COST_BASE_ADJ',   NULL,   0,0,'SIGNED',  0,'NONE',    0,0,1,0,0, N'Elements 2–5 of cost base.'),
 ('BONUS_ISSUE',       N'Bonus Issue',                           'CORPORATE_ACTION',NULL,   0,0,'NONE',    0,'RATIO',   0,0,0,1,0, N'Cost base spread; original CGT date retained.'),
 ('SPLIT',             N'Share / Unit Split',                    'CORPORATE_ACTION',NULL,   0,0,'NONE',    0,'RATIO',   0,0,0,1,0, N'No CGT event.'),
 ('CONSOLIDATION',     N'Consolidation',                         'CORPORATE_ACTION',NULL,   0,0,'NONE',    0,'RATIO',   0,0,0,1,0, N'No CGT event.'),
 ('DEMERGER',          N'Demerger',                              'CORPORATE_ACTION','G1',   1,0,'DECREASE',0,'TRANSFER',0,0,0,1,1, N'Div 125 rollover; cost base % to new entity.'),
 ('SCRIP_ROLLOVER',    N'Scrip-for-Scrip Rollover',              'CORPORATE_ACTION','A1',   1,1,'NONE',    0,'TRANSFER',0,0,0,1,1, N'Subdiv 124-M; cost base & CGT date carried over.');

INSERT INTO ref.cgt_category VALUES
 ('DISCOUNT',     N'Discountable gain (held > 12 months, pre-reform / excluded entity)'),
 ('NON_DISCOUNT', N'Non-discount gain'),
 ('INDEXED',      N'Indexed gain (post-reform, CPI indexed cost base)'),
 ('LOSS',         N'Capital loss');

INSERT INTO ref.allocation_method VALUES
 ('FIFO', N'First in, first out'), ('LIFO', N'Last in, first out'), ('HIFO', N'Highest cost first'),
 ('MIN_TAX', N'Most tax-effective'), ('SPECIFIC', N'Specific identification');

INSERT INTO ref.tax_setting (effective_from, reform_date, mv_valuation_date, discount_rate_trust, discount_rate_super, discount_rate_company, min_tax_rate, loss_order)
VALUES ('1985-09-20', '2027-07-01', '2027-06-30', 0.500000, 0.333333, 0.000000, 0.300000, 'NON_DISCOUNT,INDEXED,DISCOUNT');
GO

INSERT INTO sec.permission_level VALUES
 ('VIEW',    N'View — read-only access, export', 1),
 ('EDIT',    N'Edit — maintain master data, transactions, prices; submit tax year', 2),
 ('APPROVE', N'Approval & Lock — approve/reject/reopen tax years, change tax settings', 3);

INSERT INTO sec.permission_capability (permission_code, capability_code) VALUES
 ('VIEW','VIEW_ALL'), ('VIEW','EXPORT'),
 ('EDIT','VIEW_ALL'), ('EDIT','EXPORT'), ('EDIT','MASTER_EDIT'), ('EDIT','TXN_EDIT'), ('EDIT','PRICE_EDIT'), ('EDIT','CPI_EDIT'), ('EDIT','TAX_SUBMIT'),
 ('APPROVE','VIEW_ALL'), ('APPROVE','EXPORT'), ('APPROVE','MASTER_EDIT'), ('APPROVE','TXN_EDIT'), ('APPROVE','PRICE_EDIT'), ('APPROVE','CPI_EDIT'),
 ('APPROVE','TAX_SUBMIT'), ('APPROVE','TAX_APPROVE_LOCK'), ('APPROVE','TAX_REJECT'), ('APPROVE','TAX_REOPEN'), ('APPROVE','SETTINGS_EDIT');
GO
