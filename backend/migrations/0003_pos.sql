-- POS (billing counter).

-- Billing devices. Each gets its own number at its outlet, so its bill numbers never clash with another device's.
CREATE TABLE IF NOT EXISTS pos_registers (
  branch     TEXT NOT NULL,
  num        INTEGER NOT NULL,
  device     TEXT NOT NULL,          -- random ID made by the browser
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  PRIMARY KEY (branch, num),
  UNIQUE (branch, device)
);

-- One row per bill. Never changed or deleted once saved; cancelling only fills in the cancelled_ columns.
-- source keeps bills from different systems apart when an outlet uses more than one. Money is in paise.
CREATE TABLE IF NOT EXISTS pos_bills (
  source           TEXT NOT NULL,    -- own (this app); petpooja once it is connected
  branch           TEXT NOT NULL,
  no               TEXT NOT NULL,
  date             TEXT NOT NULL,    -- yyyy-mm-dd, India
  at               TEXT NOT NULL,
  taxable          INTEGER NOT NULL,
  tax              INTEGER NOT NULL,
  round_off        INTEGER NOT NULL,
  total            INTEGER NOT NULL,
  cash             INTEGER NOT NULL,
  upi              INTEGER NOT NULL,
  card             INTEGER NOT NULL,
  data             TEXT NOT NULL,    -- the full bill as JSON
  received_at      TEXT NOT NULL,
  sent_by          TEXT NOT NULL,    -- the login that sent it (the bill itself says who billed)
  cancelled_at     TEXT,
  cancelled_by     TEXT,
  cancelled_reason TEXT,
  PRIMARY KEY (source, branch, no)
);
CREATE INDEX IF NOT EXISTS pos_bills_date ON pos_bills (date, branch);
