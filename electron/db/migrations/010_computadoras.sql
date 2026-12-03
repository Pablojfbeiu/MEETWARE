-- Meetware POS — Varias computadoras por sucursal
-- La principal guarda la base; las demás (terminales) se conectan por la red local.

CREATE TABLE IF NOT EXISTS terminals (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  token_hash  TEXT    NOT NULL UNIQUE,            -- SHA-256 de la clave que guarda la terminal
  active      INTEGER NOT NULL DEFAULT 1,
  printers    TEXT    NOT NULL DEFAULT '[]',      -- impresoras instaladas en esa computadora (JSON)
  version     TEXT,
  address     TEXT,
  last_seen   TEXT,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Qué computadora imprime las órdenes de cada caja (NULL = la principal).
ALTER TABLE registers ADD COLUMN print_terminal_id INTEGER REFERENCES terminals(id);

-- La fila de impresión ahora también lleva las comandas de preparación y se reparte por computadora.
CREATE TABLE print_jobs_new (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id     INTEGER NOT NULL REFERENCES sales(id),
  kind        TEXT    NOT NULL DEFAULT 'orden' CHECK(kind IN ('orden', 'comanda')),
  register_id INTEGER NOT NULL REFERENCES registers(id),
  status      TEXT    NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente', 'imprimiendo', 'impreso', 'error', 'omitido')),
  attempts    INTEGER NOT NULL DEFAULT 0,
  error       TEXT,
  terminal_id INTEGER REFERENCES terminals(id),   -- quién lo tomó (NULL = la principal)
  next_try_ms INTEGER NOT NULL DEFAULT 0,         -- reintento: no antes de este instante (ms)
  created_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  printed_at  TEXT,
  UNIQUE(sale_id, kind)
);
INSERT INTO print_jobs_new (id, sale_id, kind, register_id, status, attempts, error, created_at, printed_at)
  SELECT id, sale_id, 'orden', register_id, status, attempts, error, created_at, printed_at FROM print_jobs;
DROP TABLE print_jobs;
ALTER TABLE print_jobs_new RENAME TO print_jobs;
CREATE INDEX IF NOT EXISTS idx_print_jobs_status ON print_jobs(status, register_id);

-- lan_enabled: otras computadoras se pueden conectar a esta. lan_id: identifica a esta principal
-- para que sus terminales la vuelvan a encontrar si cambia de dirección.
INSERT OR IGNORE INTO settings (key, value) VALUES ('lan_enabled', '0');
INSERT OR IGNORE INTO settings (key, value) VALUES ('lan_id', lower(hex(randomblob(8))));
