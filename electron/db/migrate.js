const path = require('path')
const fs = require('fs')

// Cuando se corre como script directo (npm run db:migrate),
// necesitamos inicializar la BD manualmente.
const isScript = require.main === module

if (isScript) {
  const { initDB } = require('./database')
  const os = require('os')
  const dbPath = process.env.MEETWARE_DB_PATH ||
    path.join(os.homedir(), 'AppData', 'Roaming', 'Meetware', 'meetware.db')
  initDB(dbPath)
}

const { getDB } = require('./database')

function runMigrations() {
  const db = getDB()

  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      filename   TEXT    NOT NULL UNIQUE,
      applied_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
    )
  `)

  const migrationsDir = path.join(__dirname, 'migrations')
  const files = fs.readdirSync(migrationsDir)
    .filter(f => f.endsWith('.sql'))
    .sort()

  const applied = new Set(
    db.prepare('SELECT filename FROM _migrations').all().map(r => r.filename)
  )

  const pending = files.filter(f => !applied.has(f))
  if (pending.length === 0) {
    console.log('[DB] Sin migraciones pendientes')
    return 0
  }

  // Algunas migraciones reconstruyen tablas (SQLite no permite cambiar CHECKs),
  // así que las llaves foráneas se apagan mientras corren y se validan al final.
  // PRAGMA foreign_keys no tiene efecto dentro de una transacción.
  db.pragma('foreign_keys = OFF')
  try {
    for (const file of pending) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8')
      db.transaction(() => {
        db.exec(sql)
        db.prepare('INSERT INTO _migrations (filename) VALUES (?)').run(file)
      })()
      console.log(`[DB] Migración aplicada: ${file}`)
    }

    const violations = db.pragma('foreign_key_check')
    if (violations.length) {
      throw new Error(`Migración dejó ${violations.length} llaves foráneas rotas`)
    }
  } finally {
    db.pragma('foreign_keys = ON')
  }

  return pending.length
}

module.exports = { runMigrations }

if (isScript) {
  try {
    runMigrations()
  } catch (err) {
    console.error('[DB] Error en migración:', err.message)
    process.exit(1)
  }
}
