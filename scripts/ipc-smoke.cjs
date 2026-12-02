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
  const { sqlite } = require('../electron/local-db.cjs');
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
  const today = new Date();
  const todayISO = today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');
  await call('ledger:set-baseline', { productId:'ledger-smoke', code:'K-1', description:'Kardex smoke test', date:todayISO, quantity:50, unitCost:3, note:'smoke' });
  await assert.rejects(() => call('ledger:set-baseline', { productId:'ledger-smoke', code:'K-1', description:'Kardex smoke test', date:todayISO, quantity:60, unitCost:3, note:'duplicate' }), /apertura ya está registrada/);
  await call('ledger:add-movement', { id:'ledger-smoke-receipt', productId:'ledger-smoke', date:todayISO, type:'receipt', quantity:4, unitCost:3, note:'entrada', sourceDocument:'smoke' });
  await assert.rejects(() => call('ledger:add-movement', { id:'ledger-smoke-receipt', productId:'ledger-smoke', date:todayISO, type:'receipt', quantity:4, unitCost:3, note:'retry duplicate', sourceDocument:'smoke' }), /ID duplicado/);
  await assert.rejects(() => call('ledger:add-movement', { id:'ledger-smoke-sale-invalid', productId:'ledger-smoke', date:todayISO, type:'sale', quantity:55, unitCost:3, note:'salida excedida', sourceDocument:'smoke' }), /Saldo Kardex insuficiente/);
  await call('ledger:add-movement', { id:'ledger-smoke-sale', productId:'ledger-smoke', date:todayISO, type:'sale', quantity:54, unitCost:3, note:'salida válida', sourceDocument:'smoke' });
  const ledger = await call('ledger:list');
  const baseline = ledger.baselines.find(row=>row.product_id==='ledger-smoke');
  const movements = ledger.movements.filter(row=>row.product_id==='ledger-smoke');
  assert.equal(baseline.opening_quantity,50);
  assert.equal(movements.length,2);
  assert.equal(baseline.opening_quantity+movements.reduce((sum,m)=>sum+(m.movement_type==='receipt'?m.quantity:-m.quantity),0),0);
  const future = new Date(today.getFullYear(),today.getMonth(),today.getDate()+1);
  const futureISO = future.getFullYear()+'-'+String(future.getMonth()+1).padStart(2,'0')+'-'+String(future.getDate()).padStart(2,'0');
  await assert.rejects(() => call('ledger:add-movement', { id:'ledger-smoke-future', productId:'ledger-smoke', date:futureISO, type:'receipt', quantity:1, unitCost:1 }), /Movimiento inválido/);
  const yesterday = new Date(today.getFullYear(),today.getMonth(),today.getDate()-1);
  const yesterdayISO = yesterday.getFullYear()+'-'+String(yesterday.getMonth()+1).padStart(2,'0')+'-'+String(yesterday.getDate()).padStart(2,'0');
  await assert.rejects(() => call('ledger:add-movement', { id:'ledger-smoke-before', productId:'ledger-smoke', date:yesterdayISO, type:'receipt', quantity:1, unitCost:1 }), /no puede ser anterior/);
  sqlite.prepare('DELETE FROM inventory_ledger_movements WHERE product_id=?').run('ledger-smoke');
  sqlite.prepare('DELETE FROM inventory_ledger_baselines WHERE product_id=?').run('ledger-smoke');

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
