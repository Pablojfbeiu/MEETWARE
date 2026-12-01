# Relevo de sucursales de Meetware

Un Worker de Cloudflare con una base D1. Cada sucursal le manda su foto cada 5 minutos y al cerrar caja; la matriz la lee y la muestra en el menú **Sucursales**. Solo de ida: nada de aquí cambia la base de una caja.

Qué sube cada sucursal (últimos 31 días):
- ventas por día: total, tickets, canceladas y desglose por efectivo, transferencia, tarjeta y crédito;
- cajas abiertas y cierres de caja (cajero, esperado, declarado, faltante/sobrante, nota);
- existencias por corte (clave, nombre, línea, kilos, mínimo, estado).

No sube clientes, saldos, tickets uno por uno, costos ni PINs.

## Instalar (una vez)

Se necesita una cuenta gratis de Cloudflare. Desde esta carpeta (`relay/`):

```bash
npx wrangler login
```

```bash
npx wrangler d1 create meetware-relay
```

Copia el `database_id` que imprime y pégalo en `wrangler.toml`.

```bash
npx wrangler d1 execute meetware-relay --remote --file schema.sql
```

Crea la clave de administrador (24 caracteres o más) y guárdala en un lugar seguro: es la que se escribe en la caja de la matriz.

```bash
openssl rand -hex 24
```

```bash
npx wrangler secret put ADMIN_KEY
```

```bash
npx wrangler deploy
```

`deploy` imprime la dirección, por ejemplo `https://meetware-relay.tu-cuenta.workers.dev`. Para probarla:

```bash
curl https://meetware-relay.tu-cuenta.workers.dev/v1/health
```

Debe contestar `{"ok":true}`.

## Conectar las cajas

1. **Matriz** (la computadora del dueño): Configuración → Sucursales → escribe la dirección y la clave de administrador. Aparece el menú Sucursales.
2. En la misma pantalla, **Agregar** cada sucursal. Meetware muestra su clave `mws_…` una sola vez: cópiala.
3. **Cada sucursal**: Configuración → Sucursales → la misma dirección y su clave `mws_…` → **Guardar y probar**.

Si la matriz también vende, en el aviso de la clave usa "Esta caja es …" para que también mande sus datos.

## Mantenimiento

- **Clave perdida o filtrada**: en la matriz, "Clave nueva" junto a la sucursal. La anterior deja de servir.
- **Cambiar la clave de administrador**: `npx wrangler secret put ADMIN_KEY` y escribe la nueva en la matriz.
- **Actualizar el relevo** después de cambiar `src/`: `npx wrangler deploy`.
- **Costo**: cada sucursal hace unos 300 envíos al día; el plan gratis de Workers permite 100 000 solicitudes diarias.

## Cómo está hecho

- `src/core.js`: toda la lógica (rutas, claves, validación). No usa `Request`/`Response`, así que las pruebas de Meetware (`npm test`) la corren con el Node de Electron y una D1 simulada sobre SQLite.
- `src/worker.js`: adaptador a Cloudflare.
- `schema.sql`: una fila por sucursal con el hash SHA-256 de su clave (la clave no se guarda) y su última foto.

Rutas (JSON, `Authorization: Bearer <clave>`):

| Ruta | Clave | Para qué |
|---|---|---|
| `GET /v1/health` | — | Ver que el relevo está vivo |
| `GET /v1/me` | sucursal | Probar la clave de la sucursal |
| `PUT /v1/snapshot` | sucursal | Subir la foto (máx. 512 KB, `version: 1`) |
| `GET /v1/branches` | admin | Todas las sucursales con su última foto |
| `POST /v1/branches` | admin | Dar de alta (`{ name }`), regresa la clave una vez |
| `POST /v1/branches/:id/key` | admin | Clave nueva |
| `DELETE /v1/branches/:id` | admin | Dar de baja |
