// Entrada del Worker de Cloudflare: convierte Request/Response y deja todo lo demás a core.js.
import { handle, MAX_SNAPSHOT_BYTES } from './core.js'

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  },
})

export default {
  async fetch(request, env) {
    if (Number(request.headers.get('content-length') || 0) > MAX_SNAPSHOT_BYTES) {
      return json(413, { error: 'Datos demasiado grandes' })
    }
    const url = new URL(request.url)
    const bodyText = request.method === 'POST' || request.method === 'PUT' ? await request.text() : ''
    const headers = Object.fromEntries(request.headers) // Headers ya trae los nombres en minúsculas
    const { status, body } = await handle({ method: request.method, path: url.pathname, headers, bodyText }, env)
    return json(status, body)
  },
}
