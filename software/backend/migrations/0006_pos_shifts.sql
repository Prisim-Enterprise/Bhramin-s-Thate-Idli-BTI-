-- Cashier shifts at the POS: one cashier's stretch at one billing device, closed by typing the cash counted in the
-- drawer (blind). Made on the device (with or without internet) and sent like bills. Money is in paise.
-- Bills name their shift inside their data ($.shift); bills from before shifts have none.
CREATE TABLE IF NOT EXISTS pos_shifts (
  id          TEXT PRIMARY KEY,      -- made on the device
  branch      TEXT NOT NULL,
  register    INTEGER NOT NULL,      -- the billing device (pos_registers.num)
  date        TEXT NOT NULL,         -- yyyy-mm-dd, India, when it started
  opened_at   TEXT NOT NULL,
  opened_by   TEXT NOT NULL,         -- the cashier: their bills are the shift's
  opening     INTEGER,               -- counted at the start; NULL = carried on from the last count on the device
  closed_at   TEXT,
  closed_by   TEXT,                  -- the cashier, or a manager closing it for them
  counted     INTEGER,               -- in the drawer at the close, as counted
  note        TEXT NOT NULL DEFAULT '',
  received_at TEXT NOT NULL,
  sent_by     TEXT NOT NULL          -- the login that sent it
);
CREATE INDEX IF NOT EXISTS pos_shifts_day ON pos_shifts (date, branch);
CREATE INDEX IF NOT EXISTS pos_bills_shift ON pos_bills (json_extract(data, '$.shift'));
