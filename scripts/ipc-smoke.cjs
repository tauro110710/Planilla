'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'planilla-ipc-smoke-'));
process.env.PLANILLA_DATA_DIR = tempRoot;
process.env.PLANILLA_LEGACY_DB_PATH = path.join(tempRoot, 'legacy-planilla177.sqlite3');
const handlers = new Map();
let licenseBlocked = false;
const mainFrame = {};
const webContents = { mainFrame };
const fakeElectron = {
  app: { getPath(name) { return name === 'downloads' ? tempRoot : tempRoot; }, relaunch() { fakeElectron.relaunched = true; }, exit() { fakeElectron.exited = true; } },
  ipcMain: { handle(channel, handler) { handlers.set(channel, handler); } },
  dialog: { async showSaveDialog() { return fakeElectron.backupFilePath ? { canceled: false, filePath: fakeElectron.backupFilePath } : { canceled: true }; } }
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

  // Bulk opening: all selected products are snapshotted atomically into the Kardex and current draft.
  const bulkProducts=[
    {id:'bulk-p1',codigo:'B-1',descripcion:'Producto bloque 1',categoria:'General',stock:12,costoUnit:3,cpp:2.5,entradas:[],precioVenta:5,updatedAt:new Date().toISOString()},
    {id:'bulk-p2',codigo:'B-2',descripcion:'Producto bloque 2',categoria:'General',stock:7,costoUnit:8,cpp:7.5,entradas:[],precioVenta:10,updatedAt:new Date().toISOString()},
    {id:'bulk-p3',codigo:'B-3',descripcion:'Producto bloque 3',categoria:'General',stock:4,costoUnit:6,cpp:6,entradas:[],precioVenta:9,updatedAt:new Date().toISOString()},
    {id:'usd-p1',codigo:'U-1',descripcion:'Producto importado USD 1',categoria:'General',stock:5,costoUnit:0,cpp:0,entradas:[],precioVenta:20,costoMoneda:'USD',costoUsdOriginal:25.5,conversionPendiente:true,updatedAt:new Date().toISOString()},
    {id:'usd-p2',codigo:'U-2',descripcion:'Producto importado USD 2',categoria:'General',stock:3,costoUnit:0,cpp:0,entradas:[],precioVenta:15,costoMoneda:'USD',costoUsdOriginal:10,conversionPendiente:true,updatedAt:new Date().toISOString()}
  ];
  await call('data:save',{key:'inventory',value:bulkProducts});
  // USD imports remain blocked until each product has an individual Bs/USD rate and date.
  await assert.rejects(()=>call('inventory:bulk-opening',{productIds:['usd-p1'],date:yesterdayISO,costBasis:'cpp',batchId:'usd-opening-blocked'}),/convierta primero el costo USD/);
  await assert.rejects(()=>call('inventory:apply-planilla-movement',{operationId:'usd-purchase-blocked',productId:'usd-p1',date:todayISO,type:'receipt',quantity:1,unitCost:100,note:'Compra USD sin convertir',draft:{id:'usd-draft',rows:[]}}),/costo en USD pendiente de conversión/);
  await assert.rejects(()=>call('inventory:convert-usd-costs',{items:[{productId:'usd-p1',rate:0,date:todayISO}]}),/tasa Bs\/USD mayor que cero/);
  const usdConversion=await call('inventory:convert-usd-costs',{items:[{productId:'usd-p1',rate:450.25,date:yesterdayISO},{productId:'usd-p2',rate:500,date:todayISO}]});
  assert.equal(usdConversion.saved,true);assert.equal(usdConversion.convertedCount,2);
  const usdOne=usdConversion.inventory.find(p=>p.id==='usd-p1');
  const usdTwo=usdConversion.inventory.find(p=>p.id==='usd-p2');
  assert.equal(usdOne.costoUnit,11481.38);assert.equal(usdOne.cpp,11481.38);
  assert.equal(usdOne.costoUsdOriginal,25.5);assert.equal(usdOne.tasaConversion,450.25);assert.equal(usdOne.fechaConversion,yesterdayISO);
  assert.equal(usdOne.conversionPendiente,false);assert.equal(usdOne.costoMoneda,'BS');
  assert.equal(usdTwo.costoUnit,5000);assert.equal(usdTwo.tasaConversion,500);
  await assert.rejects(()=>call('inventory:convert-usd-costs',{items:[{productId:'usd-p1',rate:460,date:todayISO}]}),/no tiene una conversión USD pendiente/);
  const bulkDraft={id:'bulk-draft',updatedAt:new Date().toISOString(),header:{},rows:[]};
  await call('data:save',{key:'draft',value:bulkDraft});
  const bulkResult=await call('inventory:bulk-opening',{productIds:['bulk-p1','bulk-p2'],date:yesterdayISO,costBasis:'cpp',batchId:'bulk-test-001',note:'Carga inicial de prueba'});
  assert.equal(bulkResult.saved,true);assert.equal(bulkResult.createdCount,2);
  assert.equal(bulkResult.inventory.find(p=>p.id==='bulk-p1').stock,12,'bulk opening must preserve the live stock value');
  assert.equal(bulkResult.draft.rows.find(row=>row.productId==='bulk-p1').existenciaInicial.unid,12);
  assert.equal(bulkResult.draft.rows.find(row=>row.productId==='bulk-p1').existenciaInicial.costoUnit,2.5);
  assert.equal(bulkResult.draft.rows.find(row=>row.productId==='bulk-p2').existenciaInicial.unid,7);
  const usdOpening=await call('inventory:bulk-opening',{productIds:['usd-p1'],date:yesterdayISO,costBasis:'precio_costo',batchId:'usd-opening-after-conversion'});
  assert.equal(usdOpening.draft.rows.find(row=>row.productId==='usd-p1').existenciaInicial.costoUnit,11481.38,'converted USD cost becomes the Bs opening cost');
  // Una compra posterior debe ponderar también la existencia inicial creada en bloque.
  const bulkPurchase=await call('inventory:apply-planilla-movement',{operationId:'bulk-p1-purchase',productId:'bulk-p1',date:todayISO,type:'receipt',quantity:4,unitCost:7,note:'Compra posterior a apertura',draft:bulkDraft});
  assert.equal(bulkPurchase.inventory.find(p=>p.id==='bulk-p1').stock,16);
  await assert.rejects(()=>call('inventory:apply-planilla-movement',{operationId:'usd-purchase-missing-rate',productId:'usd-p1',date:todayISO,type:'receipt',quantity:1,unitCost:1500,purchaseUsd:2.5,draft:bulkDraft}),/requiere precio USD, tasa Bs\/USD y fecha válida/);
  const usdPurchase=await call('inventory:apply-planilla-movement',{operationId:'usd-purchase-with-rate',productId:'usd-p1',date:todayISO,type:'receipt',quantity:2,unitCost:1500,purchaseUsd:2.5,purchaseRate:600,purchaseRateDate:todayISO,note:'Compra en USD: $2.5; tasa 600; fecha '+todayISO,draft:bulkDraft});
  const usdPurchasedProduct=usdPurchase.inventory.find(p=>p.id==='usd-p1');
  assert.equal(usdPurchasedProduct.costoUnit,1500);
  assert.equal(usdPurchasedProduct.entradas.at(-1).costoUsdOriginal,2.5);
  assert.equal(usdPurchasedProduct.entradas.at(-1).tasaAplicada,600);
  assert.equal(usdPurchasedProduct.entradas.at(-1).fechaTasa,todayISO);
  const usdPurchaseLedger=(await call('ledger:list')).movements.find(m=>m.id==='usd-purchase-with-rate');
  assert.match(usdPurchaseLedger.note,/Compra en USD/);

  assert.equal(bulkPurchase.inventory.find(p=>p.id==='bulk-p1').costoUnit,7);
  assert.equal(bulkPurchase.inventory.find(p=>p.id==='bulk-p1').cpp,3.63,'CPP includes 12 units at 2.50 plus 4 units at 7.00');
  const directBsBatch=bulkPurchase.inventory.find(p=>p.id==='bulk-p1').entradas.find(batch=>batch.id==='purchase-bulk-p1-purchase');
  assert.equal(directBsBatch.costoUsdOriginal,undefined,'direct Bs purchase must not invent an original USD price');
  assert.equal(directBsBatch.tasaAplicada,undefined,'direct Bs purchase must not store a conversion rate');
  assert.equal(directBsBatch.fechaTasa,undefined,'direct Bs purchase must not store a conversion date');
  const bulkLedger=await call('ledger:list');
  assert.equal(bulkLedger.baselines.filter(row=>['bulk-p1','bulk-p2'].includes(row.product_id)).length,2);
  await assert.rejects(()=>call('inventory:bulk-opening',{productIds:['bulk-p1','bulk-p2'],date:yesterdayISO,costBasis:'cpp',batchId:'bulk-test-002'}),/ya tiene existencia inicial/);
  await assert.rejects(()=>call('inventory:bulk-opening',{productIds:['bulk-p1','bulk-p3'],date:yesterdayISO,costBasis:'cpp',batchId:'bulk-test-003'}),/ya tiene existencia inicial/);
  assert.equal((await call('ledger:list')).baselines.some(row=>row.product_id==='bulk-p3'),false,'failed mixed selection must roll back every insert');
  await assert.rejects(()=>call('inventory:delete-product',{productId:'bulk-p1'}),/tiene apertura o movimientos en el Kardex/);
  const afterProtectedDelete=await call('data:load');
  assert.equal(JSON.parse(afterProtectedDelete.state.inventory).some(product=>product.id==='bulk-p1'),true,'a product with Kardex history cannot be deleted');
  const deleteUnused=await call('inventory:delete-product',{productId:'bulk-p3'});
  assert.equal(deleteUnused.deleted,true,'a product without Kardex history can be deleted');
  assert.equal(deleteUnused.inventory.some(product=>product.id==='bulk-p3'),false);
  const afterSafeDelete=await call('data:load');
  assert.equal(JSON.parse(afterSafeDelete.state.inventory).some(product=>product.id==='bulk-p3'),false,'safe deletion persists in SQLite');




  await call('auth:logout');
  assert.equal((await call('auth:session')).authenticated, false);
  await assert.rejects(() => call('data:load'), /Sesión requerida/);

  await assert.rejects(() => call('auth:login', { username: 'ipc-admin', password: 'bad' }), /incorrectos/);
  const logged = await call('auth:login', { username: 'ipc-admin', password: 'TestPassword-177!' });
  assert.equal(logged.username, 'ipc-admin');
  assert.equal((await call('data:backup')).canceled, true);
  await call('data:save',{key:'draft',value:{backupSentinel:'latest-committed-state'}});
  const backupPath=path.join(tempRoot,'consistent-backup.sqlite3');
  const { dbPath }=require('../electron/local-db.cjs');
  fakeElectron.backupFilePath=dbPath;
  await assert.rejects(()=>call('data:backup'),/no puede sobrescribir la base de datos activa/);
  assert.equal(fs.existsSync(dbPath),true,'backup cannot overwrite the active SQLite database');
  fakeElectron.backupFilePath=backupPath;
  const backupResult=await call('data:backup');
  assert.equal(backupResult.saved,true);
  const { DatabaseSync }=require('node:sqlite');
  const backupDb=new DatabaseSync(backupPath);
  assert.equal(backupDb.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.equal(JSON.parse(backupDb.prepare("SELECT value FROM app_state WHERE key='draft'").get().value).backupSentinel,'latest-committed-state','backup contains the latest committed SQLite state, including WAL data');
  backupDb.close();
  fs.unlinkSync(backupPath);
  fakeElectron.backupFilePath=null;

  licenseBlocked = true;
  await assert.rejects(() => call('data:load'), /Prueba vencida/);
  await assert.rejects(() => call('data:save', { key: 'draft', value: {} }), /Prueba vencida/);

  // Factory reset clears every local operational/authentication table but keeps the separate license service untouched.
  const resetResult=await call('data:factory-reset');
  assert.deepEqual(resetResult,{success:true,restarting:true,licensePreserved:true});
  assert.equal(fs.existsSync(path.join(tempRoot,'planilla177.sqlite3')),false,'factory reset removes the old SQLite database file');
  assert.equal(fs.existsSync(path.join(tempRoot,'session.enc')),false,'factory reset removes the encrypted user session');
  assert.equal(license.status().blocked,true,'factory reset does not alter the independent license state');
  assert.equal(fakeElectron.relaunched,undefined,'restart is scheduled after returning the IPC response');


  service.shutdownDataService();
  console.log('Embedded IPC auth, SQLite persistence, atomic bulk opening, factory reset, license gating, and backup checks passed.');
}
main().catch(error => {
  try { require('../electron/data-service.cjs').shutdownDataService(); } catch {}
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  Module._load = originalLoad;
  fs.rmSync(tempRoot, { recursive: true, force: true });
});
