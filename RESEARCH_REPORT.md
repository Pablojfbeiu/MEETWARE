# RESEARCH_REPORT.md
## Meetware POS — Análisis de Mercado y Competencia

---

## 1. Resumen Ejecutivo

El mercado de software para carnicerías en México está dominado por soluciones genéricas adaptadas (Microsip) y algunos especializados con tecnología desactualizada (SICAR). La oportunidad concreta es una app de escritorio moderna, sin suscripción mensual, que funcione en hardware antiguo (Windows 7+) y resuelva el inventario de carne de forma nativa — no como un módulo genérico de inventario remendado.

---

## 2. Análisis de Competidores

### 🔴 Microsip Punto de Venta
**Sitio:** microsip.com

| Dimensión | Detalle |
|---|---|
| **Qué hace bien** | Muy extendido en México, integración contable, soporte local, licencia de por vida |
| **Qué hace mal** | Inventario genérico — no entiende cortes, mermas, ni venta por kilo de forma nativa. UI anticuada. Requiere capacitación larga. |
| **Precio** | ~$315–$500 MXN/mes o licencia única ~$4,000–8,000 MXN |
| **Usuario objetivo** | PyMEs en general — carnicerías lo usan pero no fue diseñado para ellas |
| **Por qué el usuario actual lo usa** | Ya lo tenían, su distribuidor lo instaló, o su contador lo conoce |

**Debilidad clave:** El módulo de inventario no distingue entre "compré media res" y "vendí 200g de diezmillo" — esa transformación (pieza → cortes → gramos vendidos) la hace el usuario a mano.

---

### 🟠 SICAR / SICAR X
**Sitio:** sicar.mx / sicarx.com

| Dimensión | Detalle |
|---|---|
| **Qué hace bien** | Especializado 100% en carnicerías, integración con básculas, etiquetas con código de barras, control de cortes |
| **Qué hace mal** | UX anticuada, instalación compleja, precio alto, soporte lento según reseñas. SICAR X es cloud (requiere internet). |
| **Precio** | Licencia única ~$4,940 MXN + soporte anual. SICAR X: mensualidad no publicada |
| **Usuario objetivo** | Carnicerías medianas/grandes con infraestructura |
| **Notas** | Es el competidor más directo. Funcionalidad adecuada pero experiencia de usuario pobre |

**Debilidad clave:** SICAR X requiere internet (no funciona offline). SICAR clásico tiene buenas funciones pero su instalación y mantenimiento es complejo para un negocio pequeño.

---

### 🟡 Pulpos POS
**Sitio:** pulpos.com

| Dimensión | Detalle |
|---|---|
| **Qué hace bien** | Muy fácil de usar, cloud, app móvil, catálogo online, integración con WhatsApp. 4.9★ en App Store. |
| **Qué hace mal** | Diseñado para retail general — sin soporte específico para mermas, transformación de piezas, ni cortes de carne |
| **Precio** | Desde $119 MXN/mes |
| **Usuario objetivo** | Negocios pequeños que quieren algo rápido y en la nube |
| **Notas** | Buena UX pero superficial para las necesidades reales de una carnicería |

---

### 🟡 Sara (soysara.mx)
**Sitio:** soysara.mx

| Dimensión | Detalle |
|---|---|
| **Qué hace bien** | Tiene función de "transformación" — convierte canal/media res en cortes con trazabilidad de inventario. Especializado. |
| **Qué hace mal** | Poco conocido, documentación escasa, UI básica, soporte limitado |
| **Precio** | No publicado |
| **Usuario objetivo** | Carnicerías que quieren trazabilidad de canal a corte |

---

### 🟢 Visorus ERP para Carnicerías
**Sitio:** sistemas.visorus.com.mx

| Dimensión | Detalle |
|---|---|
| **Qué hace bien** | ERP completo: piezas y kilos, inventario, mermas, tara, conexión con básculas |
| **Qué hace mal** | Solución enterprise — costosa, compleja, sobredimensionada para una carnicería pequeña/mediana |
| **Precio** | Cotización personalizada (alto) |
| **Usuario objetivo** | Distribuidoras y procesadoras medianas-grandes |

---

## 3. Matriz de Funcionalidades

| Función | Microsip | SICAR | Pulpos | Sara | Meetware (propuesto) |
|---|:---:|:---:|:---:|:---:|:---:|
| Venta por kg con báscula | ❌ | ✅ | ⚠️ | ✅ | ✅ |
| Transformación canal → cortes | ❌ | ✅ | ❌ | ✅ | ✅ |
| Control de mermas | ❌ | ✅ | ❌ | ✅ | ✅ |
| Funciona offline (sin internet) | ✅ | ✅ | ❌ | ? | ✅ |
| Windows 7+ compatible | ✅ | ✅ | ❌ | ? | ✅ |
| UX moderna y simple | ❌ | ❌ | ✅ | ❌ | ✅ |
| Sin suscripción mensual | ✅ | ✅ | ❌ | ? | ✅ |
| Reportes de cortes más vendidos | ❌ | ⚠️ | ⚠️ | ✅ | ✅ |
| Multi-usuario (dueño + empleado) | ✅ | ✅ | ✅ | ✅ | ✅ |
| Etiquetas con código de barras | ❌ | ✅ | ❌ | ✅ | ✅ |
| Precio accesible (<$3,000 MXN) | ✅ | ❌ | ✅/mes | ? | ✅ |

*⚠️ = parcial o limitado*

---

## 4. Oportunidad de Mercado

### El gap real
Ningún competidor tiene las tres cosas al mismo tiempo:
1. **Especialización en carne** (transformación de piezas, mermas, cortes)
2. **UX moderna y simple** (no requiere capacitación extensa)
3. **Desktop offline, Windows 7+, precio de entrada bajo**

SICAR tiene (1) pero no (2) ni precio accesible. Pulpos tiene (2) pero no (1) ni (3). Microsip tiene (3) pero no (1) ni (2).

### Usuarios desatendidos
- Carnicerías familiares con 1-5 empleados
- Negocios que tienen computadoras viejas (Windows 7/8/10) y no quieren invertir en hardware nuevo
- Dueños que no confían en la nube o no tienen internet estable en el negocio
- Negocios que usan Microsip pero sufren con el inventario de carne

### Estimado de mercado (México)
- ~50,000 carnicerías registradas en México (INEGI)
- ~70% son PyMEs sin sistema de inventario automatizado
- Segmento objetivo inicial: carnicerías urbanas con 1-3 empleados que ya intentaron algún sistema
- Precio de entrada competitivo: $1,500–2,500 MXN licencia única por negocio

---

## 5. Posicionamiento Recomendado

> **"El único POS para carnicerías que funciona sin internet, en tu computadora de siempre, y entiende cómo funciona realmente una carnicería."**

Meetware no compite con Pulpos (cloud, retail general) ni con Visorus (enterprise). Compite directamente con SICAR en el segmento de carnicerías especializadas, pero con UX moderna, precio accesible y zero dependencia de internet.

---

*Fuentes: sicar.mx, sicarx.com, pulpos.com, soysara.mx, microsip.com, visorus.com.mx, capterra.com, getapp.com*
