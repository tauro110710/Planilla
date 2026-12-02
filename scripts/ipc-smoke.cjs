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
  const yesterday = new Date(today); yesterday.setDate(yesterday.getDate()-1);
  const yesterdayISO = yesterday.getFullYear()+'-'+String(yesterday.getMonth()+1).padStart(2,'0')+'-'+String(yesterday.getDate()).padStart(2,'0');
  const atomicProduct={id:'atomic-product',codigo:'AT-1',descripcion:'Producto atómico',categoria:'General',stock:0,costoUnit:0,cpp:0,entradas:[],precioVenta:0,updatedAt:new Date().toISOString()};
  await call('data:save',{key:'inventory',value:[atomicProduct]});
  const draft1={id:'draft-atomic-1',updatedAt:new Date().toISOString(),header:{},rows:[{id:'atomic-row',productId:'atomic-product',codigo:'AT-1',descripcion:'Producto atómico',existenciaInicial:{unid:null,costoUnit:null,costoTotal:null},entradas:{unid:null,costoUnit:null,costoTotal:null},salidas:{unid:null,costoUnit:null,costoTotal:null},autoconsumo:{unid:null,costoUnit:null,costoTotal:null},retiros:{unid:null,total:null},inventarioFinal:{unid:null,costoUnit:null,costoTotal:null}}]};
  const opening=await call('inventory:apply-planilla-movement',{operationId:'atomic-opening',productId:'atomic-product',date:yesterdayISO,type:'opening',quantity:5,unitCost:4,note:'apertura',draft:draft1});
  assert.equal(opening.saved,true);assert.equal(opening.inventory[0].stock,5);assert.equal(opening.draft.id,'draft-atomic-1');assert.equal(opening.draft.rows[0].existenciaInicial.unid,5);
  const purchase=await call('inventory:apply-planilla-movement',{operationId:'atomic-purchase',productId:'atomic-product',date:todayISO,type:'receipt',quantity:2,unitCost:6,note:'compra',draft:{...draft1,id:'draft-atomic-2'}});
  assert.equal(purchase.inventory[0].stock,7);assert.equal(purchase.inventory[0].costoUnit,6);assert.equal(purchase.inventory[0].cpp,4.57);assert.equal(purchase.draft.rows[0].existenciaInicial.unid,5,'la apertura del día excluye las compras del mismo día');
  const sale=await call('inventory:apply-planilla-movement',{operationId:'atomic-sale',productId:'atomic-product',date:todayISO,type:'sale',quantity:3,unitCost:4.57,note:'venta',draft:{...draft1,id:'draft-atomic-3'}});
  assert.equal(sale.inventory[0].stock,4);assert.equal(sale.draft.rows[0].existenciaInicial.unid,5,'la apertura del día excluye ventas y compras del mismo día');assert.equal(sale.draft.rows[0].inventarioFinal.unid,4);
  const duplicate=await call('inventory:apply-planilla-movement',{operationId:'atomic-sale',productId:'atomic-product',date:todayISO,type:'sale',quantity:3,unitCost:4.57,note:'retry',draft:{...draft1,id:'should-not-replace'}});
  assert.equal(duplicate.duplicate,true);assert.equal(duplicate.inventory[0].stock,4);assert.equal(duplicate.draft.id,'draft-atomic-3');
  await assert.rejects(()=>call('inventory:apply-planilla-movement',{operationId:'atomic-overdraw',productId:'atomic-product',date:todayISO,type:'sale',quantity:5,unitCost:4.57,draft:{...draft1,id:'must-rollback'}}),/Stock insuficiente/);
  const afterRollback=await call('data:load');
  assert.equal(JSON.parse(afterRollback.state.inventory)[0].stock,4);assert.equal(JSON.parse(afterRollback.state.draft).id,'draft-atomic-3');
  const atomicLedger=await call('ledger:list');
  assert.equal(atomicLedger.baselines.filter(x=>x.product_id==='atomic-product').length,1);
  assert.equal(atomicLedger.movements.filter(x=>x.product_id==='atomic-product').length,2);
  assert.equal(sqlite.prepare('SELECT id FROM inventory_operations WHERE id=?').get('atomic-overdraw'),undefined);
  sqlite.prepare('DELETE FROM inventory_ledger_movements WHERE product_id=?').run('atomic-product');
  sqlite.prepare('DELETE FROM inventory_ledger_baselines WHERE product_id=?').run('atomic-product');
  sqlite.prepare('DELETE FROM inventory_operations WHERE product_id=?').run('atomic-product');
  await call('data:save',{key:'inventory',value:[]});
  await call('data:save',{key:'draft',value:{smoke:true}});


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
