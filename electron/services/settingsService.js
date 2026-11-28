const { getDB } = require('../db/database')

function get() {
  const rows = getDB().prepare('SELECT key, value FROM settings').all()
  return Object.fromEntries(rows.map(r => [r.key, r.value]))
}

function save(data) {
  const db = getDB()
  const upsert = db.prepare(`
    INSERT INTO settings (key, value, updated_at)
    VALUES (?, ?, datetime('now', 'localtime'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `)
  const tx = db.transaction((entries) => {
    for (const [key, value] of entries) upsert.run(key, String(value))
  })
  tx(Object.entries(data))
  return get()
}

module.exports = { get, save }
