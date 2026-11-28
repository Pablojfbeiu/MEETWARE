/**
 * Lector de solo lectura para bases Firebird 1.5/2.x (ODS 10/11), como las de Microsip,
 * sin necesitar servidor Firebird. Lee páginas de datos, expande registros (RLE) y
 * decodifica tablas de usuario con el layout de Firebird 2.5 (dfw.epp make_version):
 * mapa de nulos FLAG_BYTES(n) y campos en orden de RDB$FIELD_ID alineados por tipo.
 *
 * Los desplazamientos de las tablas de sistema (RDB$RELATIONS, RDB$RELATION_FIELDS,
 * RDB$FIELDS) son los de ODS 11; si no cuadran, readTables() lanza error en vez de
 * inventar datos.
 */
const fs = require('fs')

const PAGE_DATA = 5
const RHD = { deleted: 1, chain: 2, fragment: 4, incomplete: 8, blob: 16 }

// tipo blr → [dtype, alineación, tamaño fijo]
const BLR = {
  7: ['short', 2, 2], 8: ['long', 4, 4], 16: ['int64', 8, 8], 10: ['float', 4, 4], 27: ['double', 8, 8],
  12: ['date', 4, 4], 13: ['time', 4, 4], 35: ['timestamp', 4, 8], 14: ['char', 1, null], 37: ['varchar', 2, null],
  261: ['blob', 4, 8], 9: ['quad', 4, 8],
}

const EPOCH_MS = Date.UTC(1858, 10, 17)

// WIN1252: igual a Latin-1 salvo 0x80–0x9F.
const CP1252_HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ'
function cp1252(b) {
  let s = ''
  for (const c of b) s += c >= 0x80 && c <= 0x9f ? CP1252_HIGH[c - 0x80] : String.fromCharCode(c)
  return s
}

function sqzExpand(buf) {
  const out = []
  let i = 0
  while (i < buf.length) {
    const c = buf.readInt8(i++)
    if (c > 0) {
      for (let k = 0; k < c && i < buf.length; k++) out.push(buf[i++])
    } else if (c < 0) {
      if (i >= buf.length) break
      const b = buf[i++]
      for (let k = 0; k < -c; k++) out.push(b)
    }
  }
  return Buffer.from(out)
}

function header(buf) {
  if (buf.length < 64 || buf[0] !== 1) throw new Error('El archivo no es una base de datos Firebird')
  const pageSize = buf.readUInt16LE(0x10)
  const ods = buf.readUInt16LE(0x12) & 0x7fff
  if (![1024, 2048, 4096, 8192, 16384].includes(pageSize)) throw new Error('Tamaño de página no reconocido')
  if (ods !== 10 && ods !== 11) {
    throw new Error(`Versión de base Firebird no soportada (ODS ${ods}). Se necesita Microsip con Firebird 2.x.`)
  }
  return { pageSize, ods }
}

// Registros primarios vivos por relación: { rel → [Buffer expandido] }
function readRecords(buf, pageSize) {
  const page = (n) => buf.subarray(n * pageSize, (n + 1) * pageSize)
  const slot = (p, line) => {
    if (p.length < 24 || line >= p.readUInt16LE(22)) return null
    const off = p.readUInt16LE(24 + 4 * line)
    const len = p.readUInt16LE(26 + 4 * line)
    return off && len ? p.subarray(off, off + len) : null
  }

  const byRel = new Map()
  const pages = Math.floor(buf.length / pageSize)
  for (let n = 0; n < pages; n++) {
    const p = page(n)
    if (p[0] !== PAGE_DATA) continue
    const rel = p.readUInt16LE(20)
    const count = p.readUInt16LE(22)
    for (let line = 0; line < count; line++) {
      const rec = slot(p, line)
      if (!rec || rec.length < 13) continue
      const flags = rec.readUInt16LE(10)
      if (flags & (RHD.deleted | RHD.chain | RHD.fragment | RHD.blob)) continue

      let packed
      if (flags & RHD.incomplete) {
        // Registro partido en fragmentos: se concatenan los bytes comprimidos y luego se expanden.
        const parts = [rec.subarray(22)]
        let fPage = rec.readUInt32LE(16)
        let fLine = rec.readUInt16LE(20)
        for (let guard = 0; guard < 64 && fPage < pages; guard++) {
          const frag = slot(page(fPage), fLine)
          if (!frag) break
          if (frag.readUInt16LE(10) & RHD.incomplete) {
            parts.push(frag.subarray(22))
            fPage = frag.readUInt32LE(16)
            fLine = frag.readUInt16LE(20)
          } else {
            parts.push(frag.subarray(13))
            break
          }
        }
        packed = Buffer.concat(parts)
      } else {
        packed = rec.subarray(13)
      }

      if (!byRel.has(rel)) byRel.set(rel, [])
      byRel.get(rel).push(sqzExpand(packed))
    }
  }
  return byRel
}

const ident = (b) => b.toString('latin1').replace(/\0/g, '').trim()

function readMeta(byRel) {
  const relations = new Map()   // id → nombre
  for (const d of byRel.get(6) || []) {
    if (d.length < 74) continue
    const id = d.readUInt16LE(32)
    if (id >= 128) relations.set(id, ident(d.subarray(42, 73)))
  }

  const fields = new Map()      // tabla → [{ name, source, id }]
  for (const d of byRel.get(5) || []) {
    if (d.length < 292) continue
    const table = ident(d.subarray(35, 66))
    if (!fields.has(table)) fields.set(table, [])
    fields.get(table).push({ name: ident(d.subarray(4, 35)), source: ident(d.subarray(66, 97)), id: d.readUInt16LE(290) })
  }

  const domains = new Map()     // dominio → { length, scale, type }
  for (const d of byRel.get(2) || []) {
    if (d.length < 126) continue
    domains.set(ident(d.subarray(4, 35)), {
      length: d.readUInt16LE(120), scale: d.readInt16LE(122), type: d.readUInt16LE(124),
    })
  }
  return { relations, fields, domains }
}

function layout(cols, domains) {
  let offset = ((cols.length + 32) & ~31) >> 3
  return [...cols].sort((a, b) => a.id - b.id).map(c => {
    const dom = domains.get(c.source)
    if (!dom || !BLR[dom.type]) throw new Error(`Tipo de campo no reconocido en ${c.name}`)
    const [dtype, align, fixed] = BLR[dom.type]
    const size = dtype === 'char' ? dom.length : dtype === 'varchar' ? dom.length + 2 : fixed
    offset = (offset + align - 1) & ~(align - 1)
    const col = { ...c, dtype, offset, size, scale: dom.scale }
    offset += size
    return col
  })
}

function decodeRow(d, cols) {
  const row = {}
  for (const c of cols) {
    const byte = c.id >> 3
    const isNull = byte >= d.length || (d[byte] & (1 << (c.id & 7)))
    if (isNull || c.offset + Math.min(c.size, 2) > d.length) { row[c.name] = null; continue }
    const o = c.offset
    let v
    switch (c.dtype) {
      case 'short': v = d.readInt16LE(o); break
      case 'long': v = d.readInt32LE(o); break
      case 'int64': v = Number(d.readBigInt64LE(o)); break
      case 'float': v = d.readFloatLE(o); break
      case 'double': v = d.readDoubleLE(o); break
      case 'date': v = new Date(EPOCH_MS + d.readInt32LE(o) * 86400000).toISOString().slice(0, 10); break
      case 'timestamp': {
        const ms = EPOCH_MS + d.readInt32LE(o) * 86400000 + d.readUInt32LE(o + 4) / 10
        v = new Date(ms).toISOString().slice(0, 19).replace('T', ' ')
        break
      }
      case 'char': v = cp1252(d.subarray(o, o + c.size)).trimEnd(); break
      case 'varchar': v = cp1252(d.subarray(o + 2, o + 2 + d.readUInt16LE(o))); break
      default: v = null
    }
    if (['short', 'long', 'int64'].includes(c.dtype) && c.scale < 0) v = v / 10 ** -c.scale
    row[c.name] = v
  }
  return row
}

/** Lee las tablas pedidas. Devuelve { ods, tables: { NOMBRE: [filas] } }. */
function readTables(path, wanted) {
  const buf = fs.readFileSync(path)
  const { pageSize, ods } = header(buf)
  const byRel = readRecords(buf, pageSize)
  const { relations, fields, domains } = readMeta(byRel)

  const tables = {}
  for (const [id, name] of relations) {
    if (wanted && !wanted.includes(name)) continue
    const cols = layout(fields.get(name) || [], domains)
    tables[name] = (byRel.get(id) || []).map(d => decodeRow(d, cols))
  }
  return { ods, tables }
}

module.exports = { readTables, sqzExpand, cp1252 }
