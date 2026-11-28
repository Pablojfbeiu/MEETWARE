# data_model.md
## Feature: Registro de Venta

---

## Tablas requeridas

Este feature escribe en `sales` y `sale_items`. Lee los productos desde un array hardcodeado en código (no DB) en este sprint.

---

### `sales` — Cabecera de la venta

```sql
CREATE TABLE IF NOT EXISTS sales (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  total_amount   REAL    NOT NULL,              -- suma de todos los sale_items.subtotal
  payment_method TEXT    NOT NULL               -- 'cash' | 'card' | 'transfer'
                         CHECK (payment_method IN ('cash', 'card', 'transfer')),
  price_type     TEXT    NOT NULL DEFAULT 'retail'  -- 'retail' | 'wholesale'
                         CHECK (price_type IN ('retail', 'wholesale')),
  cashier_id     INTEGER,                       -- NULL en este sprint (sin auth aún)
  status         TEXT    NOT NULL DEFAULT 'completed'
                         CHECK (status IN ('completed', 'cancelled')),
  created_at     TEXT    NOT NULL               -- ISO8601: '2026-06-02T10:32:00'
);
```

**Decisiones:**
- `price_type` se guarda para que los reportes puedan distinguir ventas de menudeo vs mayoreo
- `cashier_id` es nullable en este sprint — se implementará cuando exista el módulo de usuarios
- `status` solo puede ser `completed` en este sprint (las cancelaciones no se guardan en DB — solo se limpia el carrito en memoria)
- `total_amount` se guarda como REAL, pero internamente se calcula como suma de subtotales redondeados a 2 decimales

---

### `sale_items` — Líneas de la venta

```sql
CREATE TABLE IF NOT EXISTS sale_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id      INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_key  TEXT    NOT NULL,    -- key del producto hardcodeado, ej: 'diezmillo'
  product_name TEXT    NOT NULL,    -- nombre al momento de la venta (snapshot)
  quantity_kg  REAL    NOT NULL,    -- peso en kg, ej: 0.450
  unit_price   REAL    NOT NULL,    -- precio por kg al momento de la venta (snapshot)
  is_manual    INTEGER NOT NULL DEFAULT 0,  -- 1 si el peso fue ingresado manualmente
  subtotal     REAL    NOT NULL     -- quantity_kg × unit_price, redondeado a 2 dec.
);
```

**Decisiones:**
- `product_name` y `unit_price` se guardan como snapshot — si el precio cambia después, el historial de ventas sigue siendo correcto
- `product_key` es el identificador del producto en el array hardcodeado (string, no FK) porque en este sprint no hay tabla `products` en DB
- `is_manual` permite que los reportes detecten cuántas ventas tuvieron peso ingresado a mano (útil para detectar problemas con la báscula)
- `ON DELETE CASCADE` en `sale_id`: si por algún error se borra una venta, sus items se borran también

---

## Productos hardcodeados (en código, no DB)

```js
// electron/data/products.js
// En el siguiente sprint esto se reemplaza por una tabla products en SQLite

const PRODUCTS = [
  // Res
  { key: 'diezmillo',       name: 'Diezmillo',         category: 'res',   unit: 'kg', price: 180, price_wholesale: 165 },
  { key: 'molida_especial', name: 'Molida especial',   category: 'res',   unit: 'kg', price: 145, price_wholesale: 130 },
  { key: 'arrachera',       name: 'Arrachera',         category: 'res',   unit: 'kg', price: 220, price_wholesale: 200 },
  { key: 'costilla',        name: 'Costilla',          category: 'res',   unit: 'kg', price: 120, price_wholesale: 108 },
  { key: 'bistec_primera',  name: 'Bistec primera',    category: 'res',   unit: 'kg', price: 195, price_wholesale: 175 },
  { key: 'chambarete',      name: 'Chambarete',        category: 'res',   unit: 'kg', price: 110, price_wholesale: 98  },
  { key: 'retazo',          name: 'Retazo',            category: 'res',   unit: 'kg', price: 85,  price_wholesale: 75  },
  { key: 'cecina',          name: 'Cecina',            category: 'res',   unit: 'kg', price: 210, price_wholesale: 190 },
  // Cerdo
  { key: 'lomo_cerdo',      name: 'Lomo de cerdo',     category: 'cerdo', unit: 'kg', price: 160, price_wholesale: 145 },
  { key: 'costilla_cerdo',  name: 'Costilla de cerdo', category: 'cerdo', unit: 'kg', price: 115, price_wholesale: 100 },
  { key: 'chorizo',         name: 'Chorizo',           category: 'cerdo', unit: 'pz', price: 35,  price_wholesale: 30  },
  // Pollo
  { key: 'pierna_pollo',    name: 'Pierna de pollo',   category: 'pollo', unit: 'kg', price: 95,  price_wholesale: 85  },
  { key: 'pechuga',         name: 'Pechuga',           category: 'pollo', unit: 'kg', price: 110, price_wholesale: 98  },
]

module.exports = { PRODUCTS }
```

---

## Migración / Schema inicial

```sql
-- electron/db/migrations/001_initial_schema.sql
-- Se ejecuta en el primer arranque de la app

CREATE TABLE IF NOT EXISTS sales (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  total_amount   REAL    NOT NULL,
  payment_method TEXT    NOT NULL CHECK (payment_method IN ('cash', 'card', 'transfer')),
  price_type     TEXT    NOT NULL DEFAULT 'retail' CHECK (price_type IN ('retail', 'wholesale')),
  cashier_id     INTEGER,
  status         TEXT    NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'cancelled')),
  created_at     TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS sale_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id      INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_key  TEXT    NOT NULL,
  product_name TEXT    NOT NULL,
  quantity_kg  REAL    NOT NULL,
  unit_price   REAL    NOT NULL,
  is_manual    INTEGER NOT NULL DEFAULT 0,
  subtotal     REAL    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale_id ON sale_items(sale_id);
```

**Índices:**
- `idx_sales_created_at` — para los reportes por fecha (se usará mucho)
- `idx_sale_items_sale_id` — para traer todos los items de una venta en O(1)
