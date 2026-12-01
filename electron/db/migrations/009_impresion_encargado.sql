-- Meetware POS — Impresión automática de órdenes y puesto de encargado

-- Impresora de cada caja (vacío = la de Configuración → Impresora).
ALTER TABLE registers ADD COLUMN printer_name TEXT NOT NULL DEFAULT '';

-- Fila de impresión: se guarda junto con la orden, por caja.
CREATE TABLE IF NOT EXISTS print_jobs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id     INTEGER NOT NULL UNIQUE REFERENCES sales(id),
  register_id INTEGER NOT NULL REFERENCES registers(id),
  status      TEXT    NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente', 'imprimiendo', 'impreso', 'error', 'omitido')),
  attempts    INTEGER NOT NULL DEFAULT 0,
  error       TEXT,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  printed_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_print_jobs_status ON print_jobs(status, register_id);

-- Crédito: lo autoriza el dueño (límite 0 = sin límite, así que hace falta un permiso aparte).
-- Los clientes que ya existen conservan el suyo; los que registre una empleada empiezan sin crédito.
ALTER TABLE customers ADD COLUMN credit_allowed INTEGER NOT NULL DEFAULT 1;

-- Encargado: registra lo que llega (sin ver costos).
CREATE TABLE users_new (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  role       TEXT    NOT NULL CHECK(role IN ('admin', 'encargado', 'cajero', 'secretaria', 'carnicero', 'carnicero_pedidos')),
  pin_hash   TEXT    NOT NULL,
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);
INSERT INTO users_new SELECT id, name, role, pin_hash, active, created_at FROM users;
DROP TABLE users;
ALTER TABLE users_new RENAME TO users;
