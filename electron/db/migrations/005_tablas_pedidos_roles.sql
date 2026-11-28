-- Meetware POS — Tablas de carniceros, cajas de mostrador/pedidos y rol carnicero

-- ─── Usuarios: rol carnicero (SQLite no permite cambiar el CHECK) ───
CREATE TABLE users_new (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  role       TEXT    NOT NULL CHECK(role IN ('admin', 'cajero', 'carnicero')),
  pin_hash   TEXT    NOT NULL,
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);
INSERT INTO users_new (id, name, role, pin_hash, active, created_at)
SELECT id, name, role, pin_hash, active, created_at FROM users;
DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

-- ─── Cajas: de mostrador (gente en el local) o de pedidos (domicilio / recoger) ───
ALTER TABLE registers ADD COLUMN kind TEXT NOT NULL DEFAULT 'mostrador' CHECK(kind IN ('mostrador', 'pedidos'));

-- ─── Tablas de carniceros: cada una manda órdenes solo a su caja ───
CREATE TABLE IF NOT EXISTS stations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL UNIQUE,
  register_id INTEGER NOT NULL REFERENCES registers(id),
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- ─── Ventas: la orden va a una caja aunque todavía no esté abierta ───
CREATE TABLE sales_new (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  cash_session_id INTEGER REFERENCES cash_sessions(id),
  register_id     INTEGER REFERENCES registers(id),
  station_id      INTEGER REFERENCES stations(id),
  customer_id     INTEGER REFERENCES customers(id),
  user_id         INTEGER REFERENCES users(id),
  prepared_by     INTEGER REFERENCES users(id),
  folio           TEXT    NOT NULL UNIQUE,
  reference       TEXT,
  order_type      TEXT    NOT NULL DEFAULT 'mostrador' CHECK(order_type IN ('mostrador', 'domicilio', 'recoger')),
  contact_name    TEXT,
  contact_phone   TEXT,
  contact_address TEXT,
  deliver_at      TEXT,
  total_cents     INTEGER NOT NULL,
  payment_method  TEXT    CHECK(payment_method IN ('efectivo', 'tarjeta', 'transferencia', 'credito')),
  paid_cents      INTEGER NOT NULL DEFAULT 0,
  change_cents    INTEGER NOT NULL DEFAULT 0,
  status          TEXT    NOT NULL DEFAULT 'completed' CHECK(status IN ('pending', 'completed', 'cancelled')),
  cancel_reason   TEXT,
  notes           TEXT,
  price_list_id   INTEGER REFERENCES price_lists(id),
  created_at      TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  completed_at    TEXT,
  cancelled_at    TEXT
);

INSERT INTO sales_new (
  id, cash_session_id, register_id, customer_id, user_id, folio, reference, total_cents, payment_method,
  paid_cents, change_cents, status, cancel_reason, notes, price_list_id, created_at, completed_at, cancelled_at
)
SELECT
  s.id, s.cash_session_id, (SELECT cs.register_id FROM cash_sessions cs WHERE cs.id = s.cash_session_id),
  s.customer_id, s.user_id, s.folio, s.reference, s.total_cents, s.payment_method,
  s.paid_cents, s.change_cents, s.status, s.cancel_reason, s.notes, s.price_list_id,
  s.created_at, s.completed_at, s.cancelled_at
FROM sales s;

DROP TABLE sales;
ALTER TABLE sales_new RENAME TO sales;

CREATE INDEX IF NOT EXISTS idx_sales_customer  ON sales(customer_id);
CREATE INDEX IF NOT EXISTS idx_sales_session   ON sales(cash_session_id);
CREATE INDEX IF NOT EXISTS idx_sales_created   ON sales(created_at);
CREATE INDEX IF NOT EXISTS idx_sales_completed ON sales(completed_at);
CREATE INDEX IF NOT EXISTS idx_sales_status    ON sales(status);
CREATE INDEX IF NOT EXISTS idx_sales_queue     ON sales(register_id, status);
CREATE INDEX IF NOT EXISTS idx_sales_station   ON sales(station_id, created_at);

-- ─── Red local para las tablas ───
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('tablas_enabled', '1'),
  ('tablas_port',    '4500');
