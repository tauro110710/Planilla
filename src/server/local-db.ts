import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function resolveDataDirectory() {
  const configured = process.env.PLANILLA_DATA_DIR?.trim();
  const base = configured || path.join(os.homedir(), '.planilla177');
  fs.mkdirSync(base, { recursive: true });
  return base;
}

export const databasePath = path.join(resolveDataDirectory(), 'planilla177.sqlite3');
export const db = new Database(databasePath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
  CREATE TABLE IF NOT EXISTS app_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS app_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS planilla_documents (
    id TEXT PRIMARYPRIMARY KEY,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS inventory_products (
    id TEXT PRIMARYPRIMARY KEY,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS telemetry_events (
    id INTEGER PRIMARYPRIMARY KEY AUTOINCREMENT,
    event_name TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    sent_at TEXT
  );
`.replaceAll('PRIMARYPRIMARYKEY', 'PRIMARY KEY'));

const trialRow = db.prepare("SELECT value FROM app_state WHERE key = 'trial_started_at'").get();
if (!trialRow) {
  const now = new Date().toISOString();
  const transaction = db.transaction(() => {
    db.prepare("INSERT INTO app_state (key, value) VALUES ('trial_started_at', ?)").run(now);
    db.prepare("INSERT INTO app_state (key, value) VALUES ('trial_days', '5')").run();
    db.prepare("INSERT INTO app_state (key, value) VALUES ('license_status', 'trial')").run();
  });
  transaction();
}

export function hasAdmin() {
  return Boolean(db.prepare('SELECT id FROM app_users LIMIT 1').get());
}

export function getTrialStatus() {
  const started = db.prepare("SELECT value FROM app_state WHERE key='trial_started_at'").get()?.value;
  const days = Number(db.prepare("SELECT value FROM app_state WHERE key='trial_days'").get()?.value || 5);
  const startMs = started ? Date.parse(started) : Date.now();
  const endMs = startMs + days * 24 * 60 * 60 * 1000;
  const now = Date.now();
  const remainingMs = Math.max(0, endMs - now);
  return {
    type: 'trial',
    startedAt: started,
    expiresAt: new Date(endMs).toISOString(),
    trialDays: days,
    remainingMilliseconds: remainingMs,
    remainingDays: Math.ceil(remainingMs / (24 * 60 * 60 * 1000)),
    expired: now >= endMs,
  };
}

export function createFirstAdmin(username, passwordHash) {
  const count = db.prepare('SELECT COUNT(*) AS count FROM app_users').get().count;
  if (count > 0) return false;
  db.prepare('INSERT INTO app_users (username, password_hash) VALUES (?, ?)').run(username.trim(), passwordHash);
  return true;
}

export function verifyUser(username) {
  return db.prepare('SELECT id, username, password_hash FROM app_users WHERE username = ? COLLATE NOCASE').get(username.trim());
}

export function saveState(key, value) {
  db.prepare(`INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP`).run(key, value);
}
