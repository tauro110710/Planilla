'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const legacyDir = path.join(os.homedir(), '.planilla177');
const dataDir = process.env.PLANILLA_DATA_DIR || path.join(appDataDir(), 'Planilla Art.177');
function appDataDir() { return process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'); }
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, 'planilla177.sqlite3');
const legacyPath = path.join(legacyDir, 'planilla177.sqlite3');
if (!fs.existsSync(dbPath) && fs.existsSync(legacyPath)) {
  // SQLite WAL files are copied before opening the database to preserve legacy data.
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(legacyPath + suffix)) fs.copyFileSync(legacyPath + suffix, dbPath + suffix);
  }
}
const sqlite = new DatabaseSync(dbPath);
sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
sqlite.exec(`
CREATE TABLE IF NOT EXISTS app_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS planilla_documents (id TEXT PRIMARY PRIMARY KEY,payload TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS inventory_products (id TEXT PRIMARY PRIMARY KEY,payload TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS telemetry_events (id INTEGER PRIMARY KEY AUTOINCREMENT,event_name TEXT NOT NULL,payload_json TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,sent_at TEXT);
`);
const statements = {
  hasAdmin: sqlite.prepare('SELECT id FROM app_users LIMIT 1'),
  userByName: sqlite.prepare('SELECT id,username,password_hash FROM app_users WHERE username=? COLLATE NOCASE'),
  userByToken: sqlite.prepare('SELECT u.id,u.username FROM sessions s JOIN app_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?'),
  insertUser: sqlite.prepare('INSERT INTO app_users (username,password_hash) VALUES (?,?)'),
  insertSession: sqlite.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)'),
  deleteSession: sqlite.prepare('DELETE FROM sessions WHERE token_hash=?'),
  readState: sqlite.prepare("SELECT key,value FROM app_state WHERE key IN ('draft','history','inventory','company_settings','cost_basis','auto_calculate','export_options')"),
  saveState: sqlite.prepare('INSERT INTO app_state(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP'),
  trialStart: sqlite.prepare("SELECT value FROM app_state WHERE key='trial_started_at'"),
  setTrialStart: sqlite.prepare("INSERT OR IGNORE INTO app_state(key,value) VALUES('trial_started_at',?)"),
  deleteExpired: sqlite.prepare('DELETE FROM sessions WHERE expires_at<=?'),
};
function transaction(fn) {
  sqlite.exec('BEGIN IMMEDIATE');
  try { const result=fn(); sqlite.exec('COMMIT'); return result; }
  catch (e) { sqlite.exec('ROLLBACK'); throw e; }
}
function integrity() { return sqlite.prepare('PRAGMA integrity_check').all(); }
function checkpoint() { sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE)'); }
function close() { checkpoint(); sqlite.close(); }
module.exports = { sqlite, dbPath, dataDir, statements, transaction, integrity, checkpoint, close };
