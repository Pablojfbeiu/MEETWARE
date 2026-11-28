const Database = require('better-sqlite3')
const path = require('path')
const fs = require('fs')

let db = null

function initDB(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  return db
}

function getDB() {
  if (!db) throw new Error('DB no inicializada — llama initDB primero')
  return db
}

module.exports = { initDB, getDB }
