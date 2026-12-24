-- PRISIM platform database: the list of hotels on PRISIM. Each hotel's own records live in its own database
-- (and its files in its own bucket); this table says which ones, and whether the hotel may use PRISIM.

CREATE TABLE IF NOT EXISTS hotels (
  id            TEXT PRIMARY KEY,        -- short code, lowercase letters and digits, e.g. bti
  name          TEXT NOT NULL,
  status        TEXT NOT NULL,           -- setup (database not connected yet) | active | suspended
  db_binding    TEXT NOT NULL,           -- the Worker binding of its database: DB for BTI, DB_<ID> for later hotels
  files_binding TEXT NOT NULL,           -- the Worker binding of its file bucket: FILES for BTI, FILES_<ID> later
  data          TEXT NOT NULL DEFAULT '{}', -- details as JSON: city, GSTIN, legal name, outlets, modules
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  updated_by    TEXT NOT NULL
);

-- What the PRISIM team did to hotels (added, suspended, modules changed). Each hotel's own activity stays in its database.
CREATE TABLE IF NOT EXISTS platform_log (
  at     TEXT NOT NULL,
  email  TEXT NOT NULL,
  hotel  TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL
);

-- Hotel #1: Brahmins' Thatte Idli, on the database and bucket it has always used.
INSERT OR IGNORE INTO hotels (id, name, status, db_binding, files_binding, data, created_at, updated_at, updated_by)
VALUES ('bti', 'Brahmins'' Thatte Idli', 'active', 'DB', 'FILES',
        '{"city":"Bengaluru","legalName":"PEP Hospitality and Services LLP","gstin":"29AAQFP6766L1Z5"}',
        '2026-10-29T00:00:00.000Z', '2026-12-24T00:00:00.000Z', 'setup');
