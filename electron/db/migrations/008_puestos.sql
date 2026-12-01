-- Meetware POS — Puestos: cajera de caja, secretaria de pedidos, carnicero de caja y carnicero de pedidos

-- 'cajero' queda como cajera de caja y 'carnicero' como carnicero de caja. Quien venía trabajando
-- con pedidos pasa al puesto de pedidos; el dueño lo puede cambiar en Configuración → Usuarios.
CREATE TABLE users_new (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  role       TEXT    NOT NULL CHECK(role IN ('admin', 'cajero', 'secretaria', 'carnicero', 'carnicero_pedidos')),
  pin_hash   TEXT    NOT NULL,
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);
INSERT INTO users_new (id, name, role, pin_hash, active, created_at)
SELECT u.id, u.name,
  CASE
    WHEN u.role = 'cajero' AND COALESCE(
      (SELECT r.kind FROM cash_sessions cs JOIN registers r ON r.id = cs.register_id
       WHERE cs.user_id = u.id ORDER BY cs.id DESC LIMIT 1),
      (SELECT r.kind FROM sales s JOIN registers r ON r.id = s.register_id
       WHERE s.prepared_by = u.id ORDER BY s.id DESC LIMIT 1)
    ) = 'pedidos' THEN 'secretaria'
    WHEN u.role = 'carnicero' AND EXISTS (SELECT 1 FROM sales s WHERE s.ready_by = u.id) THEN 'carnicero_pedidos'
    ELSE u.role
  END,
  u.pin_hash, u.active, u.created_at
FROM users u;
DROP TABLE users;
ALTER TABLE users_new RENAME TO users;
