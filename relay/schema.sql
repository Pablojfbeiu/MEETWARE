-- Relevo de sucursales de Meetware (D1). Una fila por sucursal con su última foto.
-- created_at / received_at: hora UTC del relevo (ISO). La foto trae su propia hora local (generated_at).
CREATE TABLE IF NOT EXISTS branches (
  id          TEXT PRIMARY KEY,          -- 12 hex
  name        TEXT NOT NULL,
  key_hash    TEXT NOT NULL UNIQUE,      -- sha256 de la clave mws_...; la clave no se guarda
  created_at  TEXT NOT NULL,
  received_at TEXT,
  payload     TEXT                       -- JSON de la última foto
);
