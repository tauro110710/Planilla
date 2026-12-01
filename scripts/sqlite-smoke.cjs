'use strict';
const { sqlite, integrity, checkpoint, close, transaction } = require('../electron/local-db.cjs');
try {
  transaction(() => {
    sqlite.prepare("INSERT INTO app_state(key,value) VALUES(?,?)").run('ipc-smoke', 'sqlite-ok');
    sqlite.prepare("INSERT INTO app_users(username,password_hash) VALUES(?,?)").run('smoke-user', 'test-hash');
  });
  const state = sqlite.prepare("SELECT value FROM app_state WHERE key='ipc-smoke'").get();
  const user = sqlite.prepare("SELECT username FROM app_users WHERE username='smoke-user'").get();
  if (state?.value !== 'sqlite-ok' || user?.username !== 'smoke-user') throw new Error('SQLite read/write test failed.');
  const check = integrity();
  if (!check.length || check.some(row => row.integrity_check !== 'ok')) throw new Error('SQLite integrity_check failed.');
  checkpoint();
  console.log('Embedded Electron SQLite database creation, transaction, read/write, and integrity checks passed.');
} finally {
  close();
}
