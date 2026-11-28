-- Meetware POS — Abonos de clientes (pagos a cuenta de crédito)

CREATE TABLE IF NOT EXISTS customer_payments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id  INTEGER NOT NULL REFERENCES customers(id),
  amount_cents INTEGER NOT NULL,
  method       TEXT    NOT NULL DEFAULT 'efectivo' CHECK(method IN ('efectivo', 'tarjeta')),
  notes        TEXT,
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_customer_payments_customer ON customer_payments(customer_id);
CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);
