# spec.md
## Feature: Registro de Venta

**Resumen:** El cajero selecciona uno o más cortes, el sistema lee el peso desde la báscula (o lo recibe manualmente), calcula el precio según el tipo de cliente (menudeo / mayoreo), y registra la venta en SQLite. Genera un ticket en pantalla y lo envía a la impresora térmica.

---

## Problema que resuelve

Carlos (cajero, ver MVP_BUSINESS_PLAN.md) necesita registrar ventas rápido cuando hay fila. Hoy usa Microsip o papel — ambos son lentos y propensos a errores de cálculo. Esta pantalla es la que Carlos tiene abierta todo el día.

---

## Scope

| En scope | Fuera de scope |
|---|---|
| Seleccionar cortes de una lista hardcodeada | CRUD de catálogo de cortes (siguiente spec) |
| Leer peso desde báscula serial | Gestión de proveedores de básculas |
| Editar peso manualmente si la báscula falla | Calibración de báscula |
| Dos tipos de precio: menudeo y mayoreo | Descuentos personalizados por cliente |
| Carrito con múltiples items | Devoluciones / cancelaciones post-cobro |
| Cobro en efectivo, tarjeta o transferencia | Integración con terminal bancaria |
| Ticket en pantalla al confirmar | Reenvío de ticket por WhatsApp |
| Impresión ESC/POS en térmica | Selección de impresora múltiple |
| Guardar la venta en SQLite (`sales` + `sale_items`) | Descuento automático de inventario |
| Cancelar la venta antes de cobrar | Reporte de ventas (siguiente spec) |

---

## Flujos de usuario

### Flujo principal — Venta normal con báscula

1. Carlos abre la app → va directo a la pantalla de **Caja** (pantalla inicial)
2. Ve el grid de cortes hardcodeados, organizados por categoría
3. Toca un corte (ej. "Diezmillo") → el corte queda "seleccionado" visualmente
4. La báscula envía el peso automáticamente → se muestra en el widget de báscula en tiempo real
5. El sistema calcula: `precio = peso_kg × precio_por_kg`
6. Carlos toca **"Agregar al carrito"** → el item aparece en el panel derecho
7. Puede seguir agregando más cortes al carrito (paso 3-6 repetido)
8. Cuando termina, selecciona el método de pago
9. Si el cliente es mayoreo: Carlos activa el toggle "Mayoreo" → los precios del carrito se recalculan
10. Toca **"Cobrar $XXX"** → confirmación instantánea
11. Aparece el **ticket en pantalla** con el desglose
12. La venta se guarda en SQLite
13. Se envía a imprimir en la térmica
14. El carrito se limpia automáticamente → listo para la siguiente venta

### Flujo alternativo — Edición manual de peso

- En el paso 4: si la báscula no envía dato o Carlos quiere corregir, toca el campo de peso y lo escribe manualmente con el teclado numérico en pantalla
- El sistema calcula igual con el peso ingresado manualmente
- El ticket muestra "(peso manual)" en el item correspondiente

### Flujo alternativo — Quitar un item del carrito

- Carlos toca el ícono "×" junto a un item en el carrito
- El item desaparece y el total se recalcula
- Si el carrito queda vacío, el botón "Cobrar" se deshabilita

### Flujo alternativo — Cancelar la venta

- Carlos toca **"Cancelar venta"** (antes de cobrar)
- Aparece un diálogo de confirmación: "¿Cancelar esta venta? Se perderán todos los items."
- Si confirma: el carrito se vacía, la báscula sigue activa, vuelve al estado inicial

---

## UI / UX

- Pantalla referencia: `mockups/02_caja.html`
- Layout: sidebar izquierdo (nav) + área central (grid de cortes) + panel derecho (carrito + cobro)
- El widget de báscula siempre visible en el panel derecho, con el peso en tiempo real
- El botón "Cobrar" debe ser grande, rojo (`#991B1B`), y estar siempre visible sin scroll
- Precios y pesos usan `JetBrains Mono` para legibilidad
- En pantalla táctil: todos los elementos de toque ≥ 44px de altura
- El ticket en pantalla se muestra como un modal sobre la pantalla de caja, con botón "Cerrar" para limpiar el carrito y empezar de nuevo

---

## Dependencias

- **Electron scaffold:** proceso main + preload + renderer configurados (no existe aún — es el primer paso del dev plan)
- **SQLite schema:** tablas `products`, `sales`, `sale_items`, `users` creadas en el primer arranque
- **SerialPort:** configurado y compilado para Windows 7+ con `electron-rebuild`
- **electron-pos-printer:** instalado y configurado con la impresora térmica del negocio
- **Productos hardcodeados:** array de cortes en el código (no base de datos) para este sprint
