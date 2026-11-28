-- Meetware POS — Migración inicial

CREATE TABLE IF NOT EXISTS users (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  role       TEXT    NOT NULL CHECK(role IN ('admin', 'cajero')),
  pin_hash   TEXT    NOT NULL,
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS customers (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  name               TEXT    NOT NULL,
  phone              TEXT,
  address            TEXT,
  credit_limit_cents INTEGER NOT NULL DEFAULT 0,
  balance_cents      INTEGER NOT NULL DEFAULT 0,
  active             INTEGER NOT NULL DEFAULT 1,
  created_at         TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS products (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT    NOT NULL,
  category     TEXT,
  unit         TEXT    NOT NULL CHECK(unit IN ('kg', 'pieza')),
  price_cents  INTEGER NOT NULL,
  stock        REAL    NOT NULL DEFAULT 0,
  active       INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS cash_sessions (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id               INTEGER NOT NULL REFERENCES users(id),
  opened_at             TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  closed_at             TEXT,
  opening_amount_cents  INTEGER NOT NULL DEFAULT 0,
  closing_amount_cents  INTEGER,
  expected_amount_cents INTEGER,
  difference_cents      INTEGER,
  notes                 TEXT,
  status                TEXT    NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'closed'))
);

CREATE TABLE IF NOT EXISTS sales (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  cash_session_id INTEGER NOT NULL REFERENCES cash_sessions(id),
  customer_id     INTEGER REFERENCES customers(id),
  folio           TEXT    NOT NULL UNIQUE,
  total_cents     INTEGER NOT NULL,
  payment_method  TEXT    NOT NULL DEFAULT 'efectivo' CHECK(payment_method IN ('efectivo', 'tarjeta', 'credito')),
  paid_cents      INTEGER NOT NULL DEFAULT 0,
  change_cents    INTEGER NOT NULL DEFAULT 0,
  status          TEXT    NOT NULL DEFAULT 'completed' CHECK(status IN ('completed', 'cancelled')),
  cancel_reason   TEXT,
  notes           TEXT,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  cancelled_at    TEXT
);

CREATE TABLE IF NOT EXISTS sale_items (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id          INTEGER NOT NULL REFERENCES sales(id),
  product_id       INTEGER NOT NULL REFERENCES products(id),
  product_name     TEXT    NOT NULL,
  unit             TEXT    NOT NULL CHECK(unit IN ('kg', 'pieza')),
  quantity         REAL    NOT NULL,
  unit_price_cents INTEGER NOT NULL,
  subtotal_cents   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS purchases (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier        TEXT,
  piece_type      TEXT    NOT NULL,
  gross_weight_kg REAL    NOT NULL,
  total_cost_cents INTEGER NOT NULL,
  notes           TEXT,
  created_by      INTEGER REFERENCES users(id),
  created_at      TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id),
  product_id  INTEGER NOT NULL REFERENCES products(id),
  weight_kg   REAL    NOT NULL,
  waste_kg    REAL    NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Configuración por defecto
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('business_name',   'Mi Carnicería'),
  ('scale_port',      ''),
  ('scale_baud',      '9600'),
  ('printer_name',    ''),
  ('tax_enabled',     '0'),
  ('currency_symbol', '$');
