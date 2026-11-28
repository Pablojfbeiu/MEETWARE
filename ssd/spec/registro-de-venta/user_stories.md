# user_stories.md
## Feature: Registro de Venta

---

### US-01 — Ver el catálogo de cortes

**Como** Carlos (cajero),  
**quiero** ver todos los cortes disponibles en la pantalla de caja organizados por categoría,  
**para** poder seleccionar rápido sin buscar en menús.

**Criterios de aceptación:**
- [ ] Dado que abro la pantalla de Caja, cuando carga, entonces veo el grid de cortes hardcodeados con nombre y precio visible
- [ ] Dado que hay cortes de diferentes categorías (res, cerdo, pollo), cuando veo el grid, entonces puedo filtrar por categoría con un solo toque
- [ ] Dado que toco un corte, cuando lo selecciono, entonces el corte se resalta visualmente y queda activo para recibir el peso

---

### US-02 — Leer peso desde la báscula

**Como** Carlos (cajero),  
**quiero** que el peso del producto aparezca automáticamente en pantalla cuando pongo la carne en la báscula,  
**para** no tener que escribirlo y evitar errores.

**Criterios de aceptación:**
- [ ] Dado que la báscula está conectada por serial, cuando pongo peso en ella, entonces el valor en kg aparece en el widget de báscula en ≤ 1 segundo
- [ ] Dado que el peso está en el widget y hay un corte seleccionado, cuando veo el panel, entonces el subtotal (`peso × precio`) se calcula y muestra automáticamente
- [ ] Dado que la báscula está conectada, cuando el peso es 0.000 kg, entonces el botón "Agregar al carrito" está deshabilitado
- [ ] Dado que la báscula no está conectada o no responde, cuando intento agregar un item, entonces el widget muestra "Sin báscula — ingresa el peso manualmente"

---

### US-03 — Ingresar peso manualmente

**Como** Carlos (cajero),  
**quiero** poder escribir el peso a mano cuando la báscula falla o el producto es por pieza,  
**para** no perder la venta aunque haya un problema técnico.

**Criterios de aceptación:**
- [ ] Dado que toco el campo de peso, cuando aparece el teclado numérico en pantalla, entonces puedo ingresar kg con hasta 3 decimales (ej: 0.450)
- [ ] Dado que ingresé un peso manual, cuando agrego el item al carrito, entonces el item muestra "(manual)" junto al peso
- [ ] Dado que ingresé un peso de 0 o negativo, cuando intento agregar, entonces el campo se marca en rojo y no agrega el item

---

### US-04 — Carrito con múltiples items

**Como** Carlos (cajero),  
**quiero** agregar varios cortes a la misma venta antes de cobrar,  
**para** atender a clientes que compran más de un producto.

**Criterios de aceptación:**
- [ ] Dado que ya tengo un item en el carrito, cuando selecciono otro corte y agrego su peso, entonces el segundo item aparece en el carrito y el total se actualiza
- [ ] Dado que hay items en el carrito, cuando toco "×" junto a un item, entonces ese item se elimina y el total se recalcula
- [ ] Dado que el carrito tiene items, cuando veo el panel, entonces veo el número de items y el total en `JetBrains Mono` siempre visible

---

### US-05 — Precio mayoreo

**Como** Carlos (cajero),  
**quiero** poder cambiar los precios al precio de mayoreo para clientes que compran en cantidad,  
**para** no tener que hacer el cálculo a mano.

**Criterios de aceptación:**
- [ ] Dado que hay items en el carrito, cuando activo el toggle "Mayoreo", entonces todos los precios del carrito se recalculan al precio_mayoreo de cada corte
- [ ] Dado que el toggle está en "Mayoreo", cuando agrego un nuevo item, entonces se agrega con precio mayoreo directamente
- [ ] Dado que desactivo el toggle, cuando lo apago, entonces los precios vuelven al precio normal

---

### US-06 — Registrar cobro y guardar la venta

**Como** Carlos (cajero),  
**quiero** confirmar el cobro y que la venta quede guardada,  
**para** tener un registro de todas las transacciones del día.

**Criterios de aceptación:**
- [ ] Dado que hay al menos un item en el carrito, cuando selecciono un método de pago y toco "Cobrar", entonces la venta se guarda en SQLite con todos sus items
- [ ] Dado que toco "Cobrar", cuando se guarda la venta, entonces aparece el modal de ticket en ≤ 500ms
- [ ] Dado que la venta se guardó, cuando cierro el ticket modal, entonces el carrito se vacía y la pantalla queda lista para la siguiente venta
- [ ] Dado que hay un error al guardar (SQLite falla), cuando ocurre el error, entonces aparece un mensaje "Error al guardar la venta. Intenta de nuevo." y el carrito NO se vacía

---

### US-07 — Ticket en pantalla e impresión

**Como** Carlos (cajero),  
**quiero** ver el ticket de la venta en pantalla y que se imprima en la térmica automáticamente,  
**para** dárselo al cliente como comprobante.

**Criterios de aceptación:**
- [ ] Dado que se registra la venta, cuando aparece el ticket modal, entonces muestra: nombre del negocio, fecha/hora, lista de items (corte, peso, precio unitario, subtotal), total, método de pago
- [ ] Dado que la impresora está conectada, cuando se confirma la venta, entonces se envía el job ESC/POS automáticamente sin que Carlos tenga que hacer nada
- [ ] Dado que la impresora no está conectada, cuando se confirma la venta, entonces la venta se guarda igual y el ticket modal muestra "Impresora no disponible — venta guardada"

---

### US-08 — Cancelar la venta (edge case)

**Como** Carlos (cajero),  
**quiero** poder cancelar una venta antes de cobrar si el cliente cambia de opinión,  
**para** no registrar ventas que no ocurrieron.

**Criterios de aceptación:**
- [ ] Dado que hay items en el carrito, cuando toco "Cancelar venta", entonces aparece un diálogo de confirmación
- [ ] Dado que confirmo la cancelación, cuando acepto, entonces el carrito se vacía y NO se guarda ningún registro en la base de datos
- [ ] Dado que cancelo sin items en el carrito, cuando toco "Cancelar", entonces simplemente se limpia el estado sin diálogo de confirmación
