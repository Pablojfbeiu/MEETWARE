-- Meetware POS — Claves de artículo y listas de precios (compatibles con Microsip)

-- Clave principal (la que teclea el cajero, ej. "10" = pollo surtido).
ALTER TABLE products ADD COLUMN code TEXT;
-- Origen del registro importado (ej. "microsip:351") para poder reimportar sin duplicar.
ALTER TABLE products ADD COLUMN source_ref TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_code   ON products(code)       WHERE code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_source ON products(source_ref) WHERE source_ref IS NOT NULL;

-- Claves alternas (códigos de barras, claves viejas).
CREATE TABLE IF NOT EXISTS product_alt_codes (
  code       TEXT    PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id)
);
CREATE INDEX IF NOT EXISTS idx_alt_codes_product ON product_alt_codes(product_id);

-- Listas de precios adicionales. El precio general sigue en products.price_cents.
CREATE TABLE IF NOT EXISTS price_lists (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL UNIQUE,
  active     INTEGER NOT NULL DEFAULT 1,
  sort       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS product_prices (
  product_id    INTEGER NOT NULL REFERENCES products(id),
  price_list_id INTEGER NOT NULL REFERENCES price_lists(id),
  price_cents   INTEGER NOT NULL CHECK(price_cents >= 0),
  PRIMARY KEY (product_id, price_list_id)
);
CREATE INDEX IF NOT EXISTS idx_product_prices_list ON product_prices(price_list_id);

-- Lista con la que se cobró la venta (NULL = precio general).
ALTER TABLE sales ADD COLUMN price_list_id INTEGER REFERENCES price_lists(id);
