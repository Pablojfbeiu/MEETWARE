# BRAND_GUIDE.md
## Meetware POS — Identidad de Marca

---

## 1. Personalidad de Marca

**Confianza + Precisión.** Meetware se siente como el cuchillo de un buen carnicero: sin adornos, sin excesos, exacto. No grita, no deslumbra — simplemente funciona y lo hace bien.

**4 rasgos de personalidad:**
- **Confiable** — siempre ahí, nunca falla, da certeza
- **Preciso** — cada número cuadra, nada queda al azar
- **Directo** — sin pasos de más, sin menús escondidos
- **Profesional sin ser frío** — serio pero accesible para un negocio familiar

---

## 2. Logo

### Variante 1 — Ícono (solo símbolo)

```svg
<svg width="48" height="48" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Fondo cuadrado con esquinas redondeadas -->
  <rect width="48" height="48" rx="10" fill="#1E293B"/>
  <!-- Letra M estilizada con corte diagonal que evoca un cuchillo/precisión -->
  <path d="M10 36V12L24 26L38 12V36" stroke="#E2E8F0" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <!-- Línea de acento roja en la base — evoca el mostrador de carnicería -->
  <line x1="10" y1="38" x2="38" y2="38" stroke="#991B1B" stroke-width="3" stroke-linecap="round"/>
</svg>
```

### Variante 2 — Wordmark (ícono + texto)

```svg
<svg width="180" height="48" viewBox="0 0 180 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- Ícono -->
  <rect width="48" height="48" rx="10" fill="#1E293B"/>
  <path d="M10 36V12L24 26L38 12V36" stroke="#E2E8F0" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <line x1="10" y1="38" x2="38" y2="38" stroke="#991B1B" stroke-width="3" stroke-linecap="round"/>
  <!-- Wordmark -->
  <text x="60" y="30" font-family="Inter, system-ui, sans-serif" font-weight="700" font-size="22" fill="#1E293B" letter-spacing="-0.5">meet</text>
  <text x="106" y="30" font-family="Inter, system-ui, sans-serif" font-weight="300" font-size="22" fill="#991B1B" letter-spacing="-0.5">ware</text>
  <text x="60" y="43" font-family="Inter, system-ui, sans-serif" font-weight="400" font-size="9" fill="#64748B" letter-spacing="2">PUNTO DE VENTA</text>
</svg>
```

**Notas de uso del logo:**
- Sobre fondo claro: usar ícono con fondo oscuro `#1E293B`
- Sobre fondo oscuro: invertir colores del ícono (fondo blanco/rojo)
- Nunca distorsionar las proporciones
- Espacio mínimo alrededor: el ancho de la "M" en todas las direcciones

---

## 3. Paleta de Colores

| Nombre | Hex | Uso |
|---|---|---|
| **Slate 900** (primario) | `#0F172A` | Fondos de barra lateral, headers |
| **Slate 800** (secundario) | `#1E293B` | Cards, backgrounds secundarios |
| **Red 800** (acento) | `#991B1B` | CTAs principales, elementos de énfasis |
| **Red 700** (acento hover) | `#B91C1C` | Estados hover de botones |
| **Slate 500** (texto secundario) | `#64748B` | Labels, subtítulos, metadata |
| **Slate 200** (bordes) | `#E2E8F0` | Bordes de cards, divisores |
| **Slate 50** (fondo) | `#F8FAFC` | Background de la app |
| **White** | `#FFFFFF` | Superficie de cards principales |
| **Green 600** (éxito) | `#16A34A` | Ventas confirmadas, stock OK |
| **Red 600** (error/alerta) | `#DC2626` | Errores, stock bajo, alertas |
| **Amber 500** (advertencia) | `#F59E0B` | Advertencias, mermas altas |

### Tailwind CSS `@theme` config

```js
// tailwind.config.js
module.exports = {
  theme: {
    extend: {
      colors: {
        brand: {
          50:  '#F8FAFC',
          100: '#F1F5F9',
          200: '#E2E8F0',
          300: '#CBD5E1',
          400: '#94A3B8',
          500: '#64748B',
          600: '#475569',
          700: '#334155',
          800: '#1E293B',
          900: '#0F172A',
        },
        accent: {
          DEFAULT: '#991B1B',
          hover:   '#B91C1C',
          light:   '#FEF2F2',
        },
        success: '#16A34A',
        warning: '#F59E0B',
        danger:  '#DC2626',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      borderRadius: {
        DEFAULT: '8px',
        lg: '12px',
        xl: '16px',
      },
    },
  },
}
```

### CSS Variables (para uso sin Tailwind)

```css
:root {
  --color-bg:        #F8FAFC;
  --color-surface:   #FFFFFF;
  --color-surface-2: #1E293B;
  --color-primary:   #0F172A;
  --color-accent:    #991B1B;
  --color-accent-h:  #B91C1C;
  --color-text:      #0F172A;
  --color-text-2:    #64748B;
  --color-border:    #E2E8F0;
  --color-success:   #16A34A;
  --color-warning:   #F59E0B;
  --color-danger:    #DC2626;

  --font-sans: 'Inter', system-ui, sans-serif;
  --font-mono: 'JetBrains Mono', monospace;

  --radius:    8px;
  --radius-lg: 12px;
}
```

---

## 4. Tipografía

### Fuente Principal: **Inter**
- Google Fonts: `https://fonts.google.com/specimen/Inter`
- Pesos usados: 300 (light), 400 (regular), 500 (medium), 600 (semibold), 700 (bold)
- Uso: todo el sistema — títulos, labels, botones, datos

### Fuente Monoespaciada: **JetBrains Mono**
- Google Fonts: `https://fonts.google.com/specimen/JetBrains+Mono`
- Peso: 400, 500
- Uso: precios, pesos, cantidades en la pantalla de caja — los números deben verse como datos, no como texto

### Escala tipográfica

| Elemento | Tamaño | Peso | Uso |
|---|---|---|---|
| Título de pantalla | 24px | 700 | Nombre de la sección |
| Subtítulo | 18px | 600 | Encabezados de card |
| Cuerpo | 14px | 400 | Texto general |
| Label | 12px | 500 | Etiquetas de campo |
| Precio en caja | 32px | 700 mono | Monto a cobrar |
| Peso en caja | 24px | 500 mono | Kilogramos/gramos |

---

## 5. Voz y Tono

### Rasgos

| Sí | No |
|---|---|
| Directo y claro | Jerga técnica |
| Confirmaciones cortas | Mensajes alarmistas |
| Números siempre visibles | Eufemismos |
| Habla de dinero sin rodeos | Lenguaje corporativo |

### Microcopy — Español / Inglés

| Contexto | Español | Inglés |
|---|---|---|
| Botón venta | **Cobrar** | **Charge** |
| Venta confirmada | **Venta registrada** | **Sale recorded** |
| Stock bajo | **Poco {corte} disponible** | **Low stock: {cut}** |
| Sin ventas hoy | **Aún no hay ventas hoy** | **No sales yet today** |
| Error de báscula | **No se detectó la báscula** | **Scale not detected** |
| Cierre de caja | **Cerrar el día** | **Close day** |
| Campo vacío | **Ingresa el peso** | **Enter weight** |
| Confirmación destructiva | **¿Cancelar esta venta?** | **Cancel this sale?** |

### Tono por situación
- **Caja (uso frecuente, presión de tiempo):** Mínimas palabras. Solo lo esencial.
- **Reportes:** Informativo, números protagonistas, sin adjetivos.
- **Errores:** Explica qué pasó y qué hacer. Nunca "Error desconocido".
- **Onboarding:** Cálido, guiado paso a paso, sin asumir conocimiento técnico.

---

## 6. Aplicación de Marca — Reglas Rápidas

- ✅ Fondo oscuro (`#1E293B`) en sidebar y barra de caja
- ✅ Botón principal siempre en rojo `#991B1B`
- ✅ Números de dinero y peso en `JetBrains Mono`
- ✅ Cards con fondo blanco, borde `#E2E8F0`, radio `8px`
- ❌ No usar gradientes
- ❌ No usar colores neón ni saturados
- ❌ No mezclar más de 2 fuentes
- ❌ No usar sombras pesadas — máximo `box-shadow: 0 1px 3px rgba(0,0,0,0.1)`
