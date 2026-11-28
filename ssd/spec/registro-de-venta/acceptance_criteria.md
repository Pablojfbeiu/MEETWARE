# acceptance_criteria.md
## Feature: Registro de Venta — Definition of Done

El feature está terminado cuando todos los siguientes puntos están marcados:

---

## Funcionalidad

- [ ] **Grid de cortes** — se muestran todos los productos de `PRODUCTS` con nombre, precio y categoría
- [ ] **Filtro por categoría** — los botones de filtro (Todos / Res / Cerdo / Pollo) funcionan
- [ ] **Selección de corte** — al tocar un corte se resalta y queda activo
- [ ] **Lectura de báscula** — el peso se actualiza en el widget en tiempo real desde el puerto serial
- [ ] **Cálculo automático** — `peso × precio` se muestra mientras el cajero decide agregar
- [ ] **Edición manual de peso** — el cajero puede tocar el campo y escribir el peso; se valida que sea > 0
- [ ] **Agregar al carrito** — el item aparece en el carrito con nombre, peso, precio unitario y subtotal
- [ ] **Múltiples items** — se pueden agregar N items al mismo carrito
- [ ] **Eliminar item** — el "×" quita el item y recalcula el total
- [ ] **Toggle mayoreo** — cambia todos los precios del carrito al `price_wholesale` y recalcula
- [ ] **Métodos de pago** — se puede seleccionar efectivo, tarjeta o transferencia (uno a la vez)
- [ ] **Botón cobrar deshabilitado** — si el carrito está vacío o no hay método de pago seleccionado
- [ ] **Guardar venta** — `sales` + `sale_items` se insertan en SQLite en una sola transacción
- [ ] **Ticket en pantalla** — modal con desglose completo aparece tras confirmar la venta
- [ ] **Impresión ESC/POS** — se envía a la impresora térmica al confirmar; si falla, la venta se guarda igual
- [ ] **Carrito se limpia** — al cerrar el ticket modal, el estado vuelve al inicial
- [ ] **Cancelar venta** — diálogo de confirmación; al aceptar, el carrito se vacía sin guardar en DB

---

## Estados de error manejados

- [ ] Báscula desconectada → mensaje "Sin báscula — ingresa el peso manualmente"
- [ ] Peso manual = 0 o negativo → campo en rojo, no agrega al carrito
- [ ] Peso manual no numérico → campo en rojo, no agrega al carrito
- [ ] Error al guardar en SQLite → mensaje de error, carrito NO se vacía
- [ ] Impresora no disponible → venta se guarda, ticket en pantalla muestra aviso

---

## Calidad de código

- [ ] Toda escritura a SQLite va por `ipcMain.handle` en `main.js` — nunca desde el renderer directamente
- [ ] El handler IPC se llama `sale:register` y recibe `{ items, paymentMethod, priceType }`
- [ ] La inserción en SQLite usa una transacción: si falla algún `sale_items`, se hace rollback de `sales`
- [ ] Los precios se calculan en el proceso main (no en el renderer) para evitar manipulación
- [ ] No se introdujo ninguna librería nueva fuera del stack definido en `TECHNICAL_GUIDE.md`
- [ ] El array `PRODUCTS` está en `electron/data/products.js`, no hardcodeado en el componente React

---

## UI / UX

- [ ] El botón "Cobrar" siempre visible en el panel derecho sin hacer scroll
- [ ] Precios y pesos en `JetBrains Mono`
- [ ] Todos los elementos interactivos tienen altura mínima de 44px (uso táctil)
- [ ] Los colores del brand guide están aplicados: rojo `#991B1B` en el botón principal, slate oscuro en la barra
- [ ] El widget de báscula muestra el peso en verde cuando está activo, gris cuando no hay señal

---

## Tests

- [ ] Test unitario: `calcSubtotal(quantity, unitPrice)` → verifica redondeo a 2 decimales
- [ ] Test unitario: `buildSalePayload(cartItems, paymentMethod, priceType)` → estructura correcta para IPC
- [ ] Test de integración: `sale:register` con 3 items guarda correctamente en SQLite y hace rollback si falla

---

## Plan de desarrollo

Orden recomendado — unidades más pequeñas primero:

| # | Tarea | Complejidad | Notas |
|---|---|:---:|---|
| 1 | Scaffold Electron: `main.js`, `preload.js`, ventana inicial, Vite+React | M | Base de todo. Sin esto nada corre. |
| 2 | Schema SQLite + migración `001_initial_schema.sql` en primer arranque | S | `database.js` con `better-sqlite3` |
| 3 | Archivo `products.js` con el array hardcodeado | S | 13 cortes, 2 precios cada uno |
| 4 | Componente `ProductGrid` — muestra cortes, filtra por categoría, resalta seleccionado | S | Solo UI, sin lógica de venta aún |
| 5 | Integración `serialport` — `scale.js` lee el puerto y envía el peso via IPC al renderer | M | Requiere `electron-rebuild`. Probar con báscula real o simulador serial. |
| 6 | Widget de báscula en el renderer — escucha el evento IPC y actualiza el estado | S | Zustand: `scaleWeight`, `scaleConnected` |
| 7 | `cartStore.js` (Zustand) — add/remove items, calcSubtotal, toggle mayoreo, clear | S | Lógica pura, sin UI aún. Testeable. |
| 8 | Panel de carrito + botón Cobrar — renderiza `cartStore`, métodos de pago, deshabilita si vacío | S | UI conectada al store |
| 9 | Handler IPC `sale:register` en `main.js` + transacción SQLite | M | El punto más crítico. Incluye tests. |
| 10 | Modal de ticket en pantalla — componente con desglose y botón "Cerrar" | S | Se dispara después del IPC exitoso |
| 11 | `printer.js` — envío ESC/POS con `electron-pos-printer`; fallo silencioso | M | Probar con impresora real o apagada |
| 12 | Flujo de cancelación — diálogo de confirmación | S | 20 líneas. Va al final porque es el menor riesgo. |

**Empieza por la tarea #1.** Sin el scaffold no puedes validar ninguna otra tarea. La tarea #5 (báscula) es la más incierta técnicamente — hazla antes que la UI del carrito para detectar problemas de compatibilidad serial en Windows temprano.
