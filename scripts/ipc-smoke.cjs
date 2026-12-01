'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'planilla-ipc-smoke-'));
process.env.PLANILLA_DATA_DIR = tempRoot;
const handlers = new Map();
let licenseBlocked = false;
const mainFrame = {};
const webContents = { mainFrame };
const fakeElectron = {
  app: { getPath(name) { return name === 'downloads' ? tempRoot : tempRoot; } },
  ipcMain: { handle(channel, handler) { handlers.set(channel, handler); } },
  dialog: { async showSaveDialog() { return { canceled: true }; } }
};
const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === 'electron') return fakeElectron;
  return originalLoad.call(this, request, parent, isMain);
};

async function main() {
  const service = require('../electron/data-service.cjs');
  const license = { status: () => ({ state: licenseBlocked ? 'trial_expired' : 'trial', blocked: licenseBlocked }) };
  const safeStorageMock = {
    isEncryptionAvailable: () => true,
    encryptString: value => Buffer.from('enc:' + value),
    decryptString: value => value.toString('utf8').slice(4)
  };
  const trustedWindow = { webContents };
  service.registerDataIpc({
    licensing: license,
    safeStorage: safeStorageMock,
    getMainWindow: () => trustedWindow
  });
  const event = { sender: webContents, senderFrame: mainFrame };
  const call = (channel, ...args) => handlers.get(channel)(event, ...args);
  await assert.rejects(() => handlers.get('auth:session')({ sender: {}, senderFrame: {} }), /Origen IPC no autorizado/);
  assert.equal((await call('auth:setup-status')).setupRequired, true);
  const created = await call('auth:setup-admin', { username: 'ipc-admin', password: 'TestPassword-177!' });
  assert.equal(created.username, 'ipc-admin');
  assert.equal((await call('auth:session')).authenticated, true);

  await call('data:save', { key: 'draft', value: { smoke: true } });
  const data = await call('data:load');
  assert.equal(JSON.parse(data.state.draft).smoke, true);
  assert.equal((await call('data:integrity')).ok, true);

  await call('auth:logout');
  assert.equal((await call('auth:session')).authenticated, false);
  await assert.rejects(() => call('data:load'), /Sesión requerida/);

  await assert.rejects(() => call('auth:login', { username: 'ipc-admin', password: 'bad' }), /incorrectos/);
  const logged = await call('auth:login', { username: 'ipc-admin', password: 'TestPassword-177!' });
  assert.equal(logged.username, 'ipc-admin');
  assert.equal((await call('data:backup')).canceled, true);

  licenseBlocked = true;
  await assert.rejects(() => call('data:load'), /Prueba vencida/);
  await assert.rejects(() => call('data:save', { key: 'draft', value: {} }), /Prueba vencida/);

  service.shutdownDataService();
  console.log('Embedded IPC auth/setup/login/logout, SQLite data persistence, license gating, and backup cancellation checks passed.');
}
main().catch(error => {
  try { require('../electron/data-service.cjs').shutdownDataService(); } catch {}
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  Module._load = originalLoad;
  fs.rmSync(tempRoot, { recursive: true, force: true });
});
