# TECHNICAL_GUIDE.md
## Meetware POS — Guía Técnica

---

## 1. Stack Tecnológico

| Capa | Tecnología | Por qué |
|---|---|---|
| **Framework desktop** | Electron 22.x | Última versión con soporte oficial Windows 7. Permite construir apps de escritorio con tecnologías web. Amplio ecosistema. |
| **UI** | React 18 + Tailwind CSS | React para componentes reutilizables de caja, inventario y reportes. Tailwind para aplicar el brand guide sin CSS custom. |
| **Base de datos** | SQLite (via `better-sqlite3`) | Archivo local `.db` — sin servidor, sin configuración, funciona offline, respaldo fácil (copiar el archivo). Ideal para un negocio sin infraestructura IT. |
| **Estado global** | Zustand | Liviano, sin boilerplate. Maneja el estado de la sesión de caja, usuario activo y carrito de venta. |
| **Comunicación básculas** | `serialport` (Node.js) | Lee el peso desde básculas con puerto serial (RS-232 o USB-Serial). Es el estándar en básculas de carnicería LATAM. |
| **Impresión de tickets** | `electron-pos-printer` | Protocolo ESC/POS compatible con impresoras térmicas de 58mm y 80mm (las más comunes en carnicerías). |
| **Empaquetado/distribución** | `electron-builder` | Genera instaladores `.exe` para Windows. Soporte para auto-update futuro. |
| **Gráficas en reportes** | `recharts` | Componentes React para las gráficas de ventas y cortes más vendidos. Sin dependencias pesadas. |

### Por qué NO otras opciones
- **Tauri:** Usa WebView2 de Windows, que no está disponible en Windows 7 sin pasos extras de instalación. Descartado.
- **.NET WinForms:** Requeriría un stack completamente diferente al confirmado. Mayor curva de desarrollo.
- **App web en la nube:** El negocio requiere offline. Descartado por diseño.
- **Electron versión reciente (>22):** Electron 23+ eliminó soporte Windows 7. Se debe fijar `"electron": "22.3.27"` en package.json.

---

## 2. Modelos de Datos

### Entidades principales

```
users
├── id (INTEGER PK)
├── name (TEXT)
├── role (TEXT: 'owner' | 'cashier')
├── pin (TEXT, hash bcrypt)
└── active (INTEGER: 0|1)

products (cortes)
├── id (INTEGER PK)
├── name (TEXT) — ej: "Diezmillo", "Molida especial"
├── category (TEXT) — ej: "res", "cerdo", "pollo"
├── unit (TEXT: 'kg' | 'piece' | 'portion')
├── price_per_unit (REAL) — precio por kg o por pieza
├── stock_quantity (REAL) — en kg o unidades
├── low_stock_threshold (REAL) — alerta cuando baja de este valor
├── barcode (TEXT, nullable)
└── active (INTEGER: 0|1)

purchases (entradas de mercancía)
├── id (INTEGER PK)
├── supplier (TEXT)
├── total_weight_kg (REAL) — peso total comprado (ej: media res = 95kg)
├── total_cost (REAL)
├── notes (TEXT)
├── created_by (FK → users.id)
└── created_at (TEXT, ISO8601)

purchase_items (desglose de entrada en cortes)
├── id (INTEGER PK)
├── purchase_id (FK → purchases.id)
├── product_id (FK → products.id)
├── allocated_weight_kg (REAL) — cuánto de esa compra se asignó a este corte
└── waste_kg (REAL, default 0) — merma registrada

sales (ventas)
├── id (INTEGER PK)
├── total_amount (REAL)
├── payment_method (TEXT: 'cash' | 'card' | 'transfer')
├── cashier_id (FK → users.id)
├── status (TEXT: 'completed' | 'cancelled')
└── created_at (TEXT, ISO8601)

sale_items (líneas de venta)
├── id (INTEGER PK)
├── sale_id (FK → sales.id)
├── product_id (FK → products.id)
├── quantity (REAL) — kg o unidades
├── unit_price (REAL) — precio al momento de la venta
└── subtotal (REAL)

daily_closings (cierres de caja)
├── id (INTEGER PK)
├── date (TEXT, YYYY-MM-DD)
├── total_sales (REAL)
├── total_transactions (INTEGER)
├── cash_amount (REAL)
├── card_amount (REAL)
├── transfer_amount (REAL)
├── notes (TEXT)
├── closed_by (FK → users.id)
└── created_at (TEXT, ISO8601)
```

### ERD simplificado

```
users ──────────────────┐
  │                     │
  │ (created_by)        │ (cashier_id / closed_by)
  ▼                     ▼
purchases          sales ──────────── daily_closings
  │                  │
  │                  │ (1:N)
  ▼                  ▼
purchase_items    sale_items
  │                  │
  │ (product_id)     │ (product_id)
  └────────┬─────────┘
           ▼
        products
```

---

## 3. Arquitectura de la Aplicación

### Estructura de carpetas

```
meetware/
├── package.json
├── electron/
│   ├── main.js          — proceso principal de Electron
│   ├── preload.js       — bridge seguro entre renderer y Node
│   ├── db/
│   │   ├── schema.sql   — definición de tablas
│   │   ├── migrations/  — cambios de esquema versionados
│   │   └── database.js  — inicialización y helpers de SQLite
│   └── services/
│       ├── scale.js     — lectura de básculas por serial port
│       └── printer.js   — impresión ESC/POS
├── src/                 — React app (renderer)
│   ├── main.jsx
│   ├── stores/          — Zustand stores
│   │   ├── cartStore.js
│   │   ├── sessionStore.js
│   │   └── settingsStore.js
│   ├── screens/
│   │   ├── POS/         — pantalla de caja
│   │   ├── Inventory/   — entradas de mercancía
│   │   ├── Reports/     — reportes y gráficas
│   │   ├── Catalog/     — gestión de cortes
│   │   └── Settings/    — configuración de báscula, impresora, usuarios
│   ├── components/      — componentes reutilizables
│   └── utils/
├── public/
└── dist/                — build generado por electron-builder
```

### Comunicación Renderer ↔ Main process

Electron separa el proceso de UI (renderer) del proceso de Node.js (main). La comunicación va por IPC:

```js
// Desde la UI (renderer):
window.electronAPI.registerSale(saleData)

// En preload.js expone métodos seguros:
contextBridge.exposeInMainWorld('electronAPI', {
  registerSale: (data) => ipcRenderer.invoke('sale:register', data),
  getProducts:  ()     => ipcRenderer.invoke('products:getAll'),
  readScale:    ()     => ipcRenderer.invoke('scale:read'),
  // etc.
})

// En main.js maneja los eventos:
ipcMain.handle('sale:register', (event, data) => {
  return saleService.register(data) // escribe en SQLite
})
```

---

## 4. Decisiones de Arquitectura

| Decisión | Elección | Razón |
|---|---|---|
| **Monolito vs micro** | Monolito | App de un solo negocio, un usuario a la vez. La complejidad de microservicios no aplica. |
| **Base de datos** | SQLite local | Sin servidor, respaldo = copiar archivo, funciona offline, suficiente para el volumen de una carnicería (< 500 ventas/día). |
| **Estado de la sesión** | Zustand en memoria | El carrito de venta, el cajero activo y la báscula son estado transitorio — no necesitan persistencia entre reinicios. |
| **Seguridad de datos** | PIN de usuario, no contraseña | Los empleados de carnicería no necesitan login complejo. Un PIN de 4 dígitos es suficiente y rápido en caja. |
| **Actualizaciones** | Manual en MVP, `electron-updater` después | Para la versión inicial distribuida a mano. Cuando escale, agregar canal de actualizaciones automáticas. |
| **Impresión** | ESC/POS directo | Sin necesidad de instalar drivers de impresora. Funciona con cualquier térmica genérica de 58/80mm. |

---

## 5. Integración con Básculas

Las básculas de carnicería envían el peso por puerto serial en formato texto:

```
// Formato típico (varía por modelo):
"  0.450 KG\r\n"  → parsear: 0.450 kg

// En scale.js:
const { SerialPort } = require('serialport')
const port = new SerialPort({ path: 'COM3', baudRate: 9600 })
port.on('data', (data) => {
  const weight = parseFloat(data.toString().trim())
  mainWindow.webContents.send('scale:weight', weight)
})
```

La pantalla de caja escucha este evento y actualiza el peso automáticamente. Si no hay báscula conectada, el cajero puede ingresar el peso manual.

---

## 6. Seguridad

- **PINs de usuario:** guardados como hash bcrypt en SQLite. Nunca en texto plano.
- **Roles:** `owner` ve todo. `cashier` solo puede registrar ventas y consultar catálogo — sin acceso a reportes de costo ni configuración.
- **Respaldo de DB:** el dueño puede exportar una copia del archivo `.db` desde la pantalla de configuración. Recomendado: copiar automáticamente a USB cada cierre de día.
- **Sin conexión a internet:** el sistema no transmite datos a ningún servidor. Toda la información queda en la computadora del negocio.

---

## 7. Consideraciones de Compatibilidad Windows 7

- Fijar `"electron": "22.3.27"` — última versión con soporte W7.
- El instalador generado por `electron-builder` debe incluir los runtime necesarios (Visual C++ Redistributable). Configurar en `electron-builder.yml`.
- Evitar APIs de Node.js introducidas después de Node 16 (la que empaqueta Electron 22).
- Probar en máquina virtual con Windows 7 SP1 antes de cada release.
- `serialport` requiere compilación nativa — usar `electron-rebuild` como parte del build.
