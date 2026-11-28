-- Meetware POS — Pedidos por web y preparación de pedidos

-- ─── Tablas: de despacho (mandan órdenes o levantan pedidos) o de preparación de pedidos ───
ALTER TABLE stations ADD COLUMN kind TEXT NOT NULL DEFAULT 'despacho' CHECK(kind IN ('despacho', 'preparacion'));

-- ─── Pedidos: los carniceros de pedidos los preparan y los marcan como hechos ───
-- prep_status es NULL en ventas de mostrador; 'pendiente' o 'listo' en domicilio / recoger.
ALTER TABLE sales ADD COLUMN prep_status TEXT CHECK(prep_status IN ('pendiente', 'listo'));
ALTER TABLE sales ADD COLUMN ready_at TEXT;
ALTER TABLE sales ADD COLUMN ready_by INTEGER REFERENCES users(id);
ALTER TABLE sales ADD COLUMN comanda_printed_at TEXT;

-- Los pedidos que siguen por cobrar entran a la lista de preparación.
UPDATE sales SET prep_status = 'pendiente'
WHERE status = 'pending' AND order_type IN ('domicilio', 'recoger');

CREATE INDEX IF NOT EXISTS idx_sales_prep ON sales(register_id, prep_status);

-- Impresora de las comandas (vacío = la misma de los tickets).
INSERT OR IGNORE INTO settings (key, value) VALUES ('comanda_printer', '');
