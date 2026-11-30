import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const dataDir = process.env.PLANILLA_DATA_DIR?.trim() || path.join(os.homedir(), '.planilla177');
fs.mkdirSync(dataDir, { recursive: true });

export const databasePath = path.join(dataDir, 'planilla177.sqlite3');
const sqlite = new DatabaseSync(databasePath);
sqlite.exec('PRAGMA journal_mode = WAL');
export const db = {
  prepare: sqlite.prepare.bind(sqlite),
  run(sql: string, ...params: unknown[]) {
    return sqlite.prepare(sql).run(...params);
  },
  exec: sqlite.exec.bind(sqlite),
  query: sqlite.prepare.bind(sqlite),
  transaction<T>(callback: () => T) {
    return () => {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const result = callback();
        sqlite.exec('COMMIT');
        return result;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    };
  },
  serialize() {
    sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    return fs.readFileSync(databasePath);
  },
};
// Prioritize durability of committed local records over write throughput.
db.run('PRAGMA synchronous = FULL');
db.run('PRAGMA foreign_keys = ON');
db.run('PRAGMA busy_timeout = 5000');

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
    id TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS inventory_products (
    id TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS telemetry_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_name TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    sent_at TEXT
  );
`);

export function hasAdmin() {
  return Boolean(db.prepare('SELECT id FROM app_users LIMIT 1').get());
}

export function getTrialStatus() {
  const configuredStart = (db.prepare("SELECT value FROM app_state WHERE key='trial_started_at'").get() as {value:string} | undefined)?.value;
  const configuredDays = Number((db.prepare("SELECT value FROM app_state WHERE key='trial_days'").get() as {value:string} | undefined)?.value);
  const days = Number.isInteger(configuredDays) && configuredDays > 0 && configuredDays <= 30 ? configuredDays : 5;
  if (configuredDays !== days) {
    db.prepare("INSERT INTO app_state (key,value,updated_at) VALUES ('trial_days',?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP").run(String(days));
  }
  let started = configuredStart;
  let startMs = started ? Date.parse(started) : NaN;

  // If trial metadata was lost/corrupted, recover the original start date from
  // the first administrator record instead of incorrectly expiring the product.
  if (!Number.isFinite(startMs)) {
    const admin = db.prepare('SELECT created_at FROM app_users ORDER BY id ASC LIMIT 1').get() as { created_at?: string } | undefined;
    const recoveredMs = admin?.created_at ? Date.parse(/Z|[+-]\d{2}:?\d{2}$/.test(admin.created_at) ? admin.created_at : `${admin.created_at.replace(' ', 'T')}Z`) : NaN;
    if (Number.isFinite(recoveredMs)) {
      started = new Date(recoveredMs).toISOString();
      startMs = recoveredMs;
      db.prepare("INSERT INTO app_state (key,value,updated_at) VALUES ('trial_started_at',?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP").run(started);
      db.prepare("INSERT OR IGNORE INTO app_state (key,value) VALUES ('trial_days',?)").run(String(days));
    }
  }

  const validStart = Number.isFinite(startMs);
  const endMs = validStart ? startMs + days * 86400000 : null;
  const expired = !validStart || Date.now() >= (endMs as number);
  const remainingMs = validStart && !expired ? Math.max(0, (endMs as number) - Date.now()) : 0;
  return {
    type: 'trial',
    startedAt: validStart ? started : null,
    expiresAt: validStart ? new Date(endMs as number).toISOString() : null,
    trialDays: days,
    remainingMilliseconds: remainingMs,
    remainingDays: Math.ceil(remainingMs / 86400000),
    expired,
  };
}

export function createFirstAdmin(username: string, passwordHash: string) {
  const tx = db.transaction(() => {
    const count = (db.prepare('SELECT COUNT(*) AS count FROM app_users').get() as {count:number}).count;
    if (count > 0) return null;
    const result = db.prepare('INSERT INTO app_users (username, password_hash) VALUES (?, ?)').run(username.trim(), passwordHash);
    const now = new Date().toISOString();
    // Create administrator and trial metadata atomically, so an interrupted
    // first-install flow cannot leave a configured app with an expired trial.
    db.prepare("INSERT OR IGNORE INTO app_state (key,value) VALUES ('trial_started_at',?)").run(now);
    db.prepare("INSERT OR IGNORE INTO app_state (key,value) VALUES ('trial_days','5')").run();
    db.prepare("INSERT OR IGNORE INTO app_state (key,value) VALUES ('license_status','trial')").run();
    return Number(result.lastInsertRowid);
  });
  return tx();
}

export function findUser(username: string): {id:number;username:string;password_hash:string} | undefined {
  return db.prepare('SELECT id, username, password_hash FROM app_users WHERE username = ? COLLATE NOCASE').get(username.trim()) as {id:number;username:string;password_hash:string} | undefined;
}

export function saveState(key: string, value: string) {
  db.prepare(`INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP`).run(key, value);
}
