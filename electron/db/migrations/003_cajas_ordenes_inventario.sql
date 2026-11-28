-- Meetware POS — Cajas, órdenes de venta, transferencia e inventario automático

-- ─── Cajas (puntos de cobro) ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS registers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL UNIQUE,
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

INSERT OR IGNORE INTO registers (id, name) VALUES (1, 'Caja 1');

-- Una sesión pertenece a una caja; cierre desglosado por forma de pago.
ALTER TABLE cash_sessions ADD COLUMN register_id INTEGER REFERENCES registers(id);
ALTER TABLE cash_sessions ADD COLUMN closed_by   INTEGER REFERENCES users(id);
ALTER TABLE cash_sessions ADD COLUMN summary_json TEXT;
UPDATE cash_sessions SET register_id = 1 WHERE register_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_cash_sessions_register ON cash_sessions(register_id, status);

-- ─── Ventas: órdenes pendientes, referencia y transferencia ─────────
-- SQLite no permite modificar CHECKs: se reconstruye la tabla.
CREATE TABLE sales_new (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  cash_session_id INTEGER NOT NULL REFERENCES cash_sessions(id),
  customer_id     INTEGER REFERENCES customers(id),
  user_id         INTEGER REFERENCES users(id),
  folio           TEXT    NOT NULL UNIQUE,
  reference       TEXT,
  total_cents     INTEGER NOT NULL,
  payment_method  TEXT    CHECK(payment_method IN ('efectivo', 'tarjeta', 'transferencia', 'credito')),
  paid_cents      INTEGER NOT NULL DEFAULT 0,
  change_cents    INTEGER NOT NULL DEFAULT 0,
  status          TEXT    NOT NULL DEFAULT 'completed' CHECK(status IN ('pending', 'completed', 'cancelled')),
  cancel_reason   TEXT,
  notes           TEXT,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  completed_at    TEXT,
  cancelled_at    TEXT
);

INSERT INTO sales_new (
  id, cash_session_id, customer_id, user_id, folio, total_cents, payment_method,
  paid_cents, change_cents, status, cancel_reason, notes, created_at, completed_at, cancelled_at
)
SELECT
  s.id, s.cash_session_id, s.customer_id,
  (SELECT cs.user_id FROM cash_sessions cs WHERE cs.id = s.cash_session_id),
  s.folio, s.total_cents, s.payment_method,
  s.paid_cents, s.change_cents, s.status, s.cancel_reason, s.notes, s.created_at, s.created_at, s.cancelled_at
FROM sales s;

DROP TABLE sales;
ALTER TABLE sales_new RENAME TO sales;

CREATE INDEX IF NOT EXISTS idx_sales_customer  ON sales(customer_id);
CREATE INDEX IF NOT EXISTS idx_sales_session   ON sales(cash_session_id);
CREATE INDEX IF NOT EXISTS idx_sales_created   ON sales(created_at);
CREATE INDEX IF NOT EXISTS idx_sales_completed ON sales(completed_at);
CREATE INDEX IF NOT EXISTS idx_sales_status    ON sales(status);

-- Costo unitario al momento de la venta → utilidad por corte.
ALTER TABLE sale_items ADD COLUMN unit_cost_cents INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_sale_items_sale    ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);

-- ─── Abonos: transferencia + caja donde se recibieron ───────────────
CREATE TABLE customer_payments_new (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id     INTEGER NOT NULL REFERENCES customers(id),
  cash_session_id INTEGER REFERENCES cash_sessions(id),
  amount_cents    INTEGER NOT NULL,
  method          TEXT    NOT NULL DEFAULT 'efectivo' CHECK(method IN ('efectivo', 'tarjeta', 'transferencia')),
  notes           TEXT,
  created_by      INTEGER REFERENCES users(id),
  created_at      TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

INSERT INTO customer_payments_new (id, customer_id, amount_cents, method, notes, created_by, created_at)
SELECT id, customer_id, amount_cents, method, notes, created_by, created_at FROM customer_payments;

DROP TABLE customer_payments;
ALTER TABLE customer_payments_new RENAME TO customer_payments;

CREATE INDEX IF NOT EXISTS idx_customer_payments_customer ON customer_payments(customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_payments_session  ON customer_payments(cash_session_id);

-- ─── Inventario ─────────────────────────────────────────────────────
-- min_stock = 0 → el sistema calcula el mínimo con el promedio de venta.
ALTER TABLE products ADD COLUMN min_stock  REAL    NOT NULL DEFAULT 0;
-- Costo promedio ponderado por unidad (kg o pieza), en centavos.
ALTER TABLE products ADD COLUMN cost_cents INTEGER NOT NULL DEFAULT 0;

-- Merma total de la entrada = peso bruto − suma de pesos netos.
ALTER TABLE purchases ADD COLUMN waste_kg REAL NOT NULL DEFAULT 0;
UPDATE purchases SET waste_kg = MAX(0, gross_weight_kg - COALESCE(
  (SELECT SUM(pi.weight_kg) FROM purchase_items pi WHERE pi.purchase_id = purchases.id), 0
));

-- Costo asignado a cada corte de la entrada (reparto por valor de venta).
ALTER TABLE purchase_items ADD COLUMN cost_cents INTEGER NOT NULL DEFAULT 0;

-- Kardex: todo cambio de existencias deja un movimiento.
CREATE TABLE IF NOT EXISTS inventory_movements (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id      INTEGER NOT NULL REFERENCES products(id),
  type            TEXT    NOT NULL CHECK(type IN ('inicial', 'entrada', 'venta', 'cancelacion', 'ajuste', 'merma')),
  quantity        REAL    NOT NULL,
  stock_after     REAL    NOT NULL,
  unit_cost_cents INTEGER,
  ref_type        TEXT,
  ref_id          INTEGER,
  reason          TEXT,
  user_id         INTEGER REFERENCES users(id),
  created_at      TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_movements_product ON inventory_movements(product_id, created_at);
CREATE INDEX IF NOT EXISTS idx_movements_created ON inventory_movements(created_at);

-- Punto de partida del kardex para productos que ya tenían existencia.
INSERT INTO inventory_movements (product_id, type, quantity, stock_after, reason)
SELECT id, 'inicial', stock, stock, 'Existencia al activar kardex'
FROM products WHERE stock <> 0;

-- ─── Configuración de ticket ────────────────────────────────────────
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('business_address', ''),
  ('business_phone',   ''),
  ('ticket_footer',    '¡Gracias por su compra!'),
  ('ticket_width',     '58'),
  ('auto_print',       '0');
