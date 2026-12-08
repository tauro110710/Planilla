'use strict';
const { app, ipcMain, dialog } = require('electron');
const { DatabaseSync } = require('node:sqlite');
const { promisify } = require('node:util');
const { scrypt: scryptCallback, randomBytes, createHash, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { sqlite, dbPath, dataDir, legacyPath, statements, transaction, integrity, checkpoint } = require('./local-db.cjs');
const scrypt = promisify(scryptCallback);

const SESSION_FILE = path.join(dataDir, 'session.enc');
const SESSION_DAYS = 30;
const LOGIN_WINDOW = 15 * 60 * 1000;
const LOGIN_LOCK = 15 * 60 * 1000;
const LOGIN_LIMIT = 5;
const loginFailures = new Map();
let sessionToken = null;
let autoBackupTimer = null;
function createAutomaticBackup() {
  try {
    const checks=integrity();
    if(!checks.length||checks.some(row=>row.integrity_check!=='ok')) throw new Error('SQLite integrity check failed; automatic backup skipped.');
    const backupDir=path.join(dataDir,'backups');
    fs.mkdirSync(backupDir,{recursive:true});
    const stamp=new Date().toISOString().replace(/[:.]/g,'-');
    const target=path.join(backupDir,'Planilla-Art177-auto-'+stamp+'.sqlite3');
    sqlite.exec("VACUUM INTO '"+target.replace(/'/g,"''")+"'");
    const backups=fs.readdirSync(backupDir).filter(name=>name.startsWith('Planilla-Art177-auto-')&&name.endsWith('.sqlite3')).sort();
    for(const old of backups.slice(0,Math.max(0,backups.length-20))) fs.unlinkSync(path.join(backupDir,old));
    return target;
  } catch(error) { console.error('[automatic-backup]',error); return null; }
}
function startAutomaticBackups() {
  if(autoBackupTimer) return;
  autoBackupTimer=setInterval(createAutomaticBackup,10*60*1000);
  autoBackupTimer.unref?.();
}
let licensing = null;
let safeStorage = null;

function hashToken(token) { return createHash('sha256').update(token).digest('hex'); }
function isValidIsoDate(value) { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const d = new Date(value+'T00:00:00.000Z'); return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===value; }
function localDateString() { const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function persistSession(token) {
  if (!safeStorage?.isEncryptionAvailable()) return;
  const encrypted = safeStorage.encryptString(token).toString('base64');
  fs.writeFileSync(SESSION_FILE, JSON.stringify({ version: 1, encrypted }), { mode: 0o600 });
}
function loadSession() {
  try {
    if (!safeStorage?.isEncryptionAvailable() || !fs.existsSync(SESSION_FILE)) return null;
    const envelope = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
    if (envelope.version !== 1 || typeof envelope.encrypted !== 'string') return null;
    return safeStorage.decryptString(Buffer.from(envelope.encrypted, 'base64'));
  } catch { return null; }
}
function sessionUser() {
  if (!sessionToken) return null;
  const now = new Date().toISOString();
  statements.deleteExpired.run(now);
  return statements.userByToken.get(hashToken(sessionToken), now) || null;
}
function issueSession(userId) {
  const token = randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  statements.insertSession.run(hashToken(token), userId, expires);
  sessionToken = token;
  persistSession(token);
}
function clearSession() {
  if (sessionToken) statements.deleteSession.run(hashToken(sessionToken));
  sessionToken = null;
  try { fs.unlinkSync(SESSION_FILE); } catch {}
}
function isSetupRequired() { return !statements.hasAdmin.get(); }
function trialStart() {
  const saved = statements.trialStart.get();
  if (saved?.value) return saved.value;
  const user = sqlite.prepare('SELECT created_at FROM app_users ORDER BY id ASC LIMIT 1').get();
  if (!user?.created_at) return null;
  const parsed = Date.parse(/Z|[+-]\d{2}:?\d{2}$/.test(user.created_at) ? user.created_at : user.created_at.replace(' ','T') + 'Z');
  if (!Number.isFinite(parsed)) return null;
  const iso = new Date(parsed).toISOString();
  statements.setTrialStart.run(iso);
  return iso;
}
function checkLicense() {
  if (!licensing) throw new Error('El módulo de licencias no está inicializado.');
  const status = licensing.status();
  if (!status || status.blocked === true) throw new Error('Prueba vencida o licencia no válida. Consulte los planes para continuar.');
}
function assertSession() {
  const user = sessionUser();
  if (!user) throw new Error('Sesión requerida. Inicie sesión nuevamente.');
  return user;
}
function assertDataAccess() {
  assertSession();
  checkLicense();
}
function parseState() {
  const rows = statements.readState.all();
  return Object.fromEntries(rows.map(row => [row.key, row.value]));
}
function saveState(key, value) {
  const permitted = new Set(['draft','history','inventory','company_settings','cost_basis','auto_calculate','export_options']);
  if (!permitted.has(key)) throw new Error('Clave de estado no permitida.');
  statements.saveState.run(key, JSON.stringify(value ?? null));
}
function registerDataIpc(options = {}) {
  startAutomaticBackups();
  licensing = options.licensing;
  const getMainWindow = options.getMainWindow || (() => null);
  function assertTrusted(event) {
    const win = getMainWindow();
    if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('Origen IPC no autorizado.');
  }
  safeStorage = options.safeStorage;
  sessionToken = loadSession();
  // Remove a saved session if it is expired or references a deleted user.
  if (!sessionUser()) clearSession();

  ipcMain.handle('auth:setup-status', (event) => { assertTrusted(event); return { setupRequired: isSetupRequired() }; });
  ipcMain.handle('auth:session', (event) => {
    assertTrusted(event);
    const user = sessionUser();
    return { authenticated: Boolean(user), user: user ? { id: user.id, username: user.username } : null };
  });
  ipcMain.handle('auth:setup-admin', async (event, credentials) => {
    assertTrusted(event);
    const username = String(credentials?.username || '').trim();
    const password = String(credentials?.password || '');
    if (!isSetupRequired()) throw new Error('La configuración inicial ya fue completada.');
    if (username.length < 3 || username.length > 80) throw new Error('El usuario debe tener entre 3 y 80 caracteres.');
    if (password.length < 10) throw new Error('La contraseña debe tener al menos 10 caracteres.');
    const salt = randomBytes(16);
    const hash = await scrypt(password, salt, 64);
    const stored = 'scrypt:' + salt.toString('hex') + ':' + hash.toString('hex');
    const id = transaction(() => {
      if (!isSetupRequired()) return null;
      const result = statements.insertUser.run(username, stored);
      const start = new Date().toISOString();
      statements.setTrialStart.run(start);
      statements.saveState.run('license_status', 'trial');
      return Number(result.lastInsertRowid);
    });
    if (!id) throw new Error('Ya existe un administrador.');
    issueSession(id);
    return { success: true, username };
  });
  ipcMain.handle('auth:login', async (event, credentials) => {
    assertTrusted(event);
    const username = String(credentials?.username || '').trim();
    const password = String(credentials?.password || '');
    const state = loginFailures.get(username.toLowerCase());
    const now = Date.now();
    if (state?.lockedUntil > now) throw new Error('Demasiados intentos. Espere 15 minutos antes de intentar de nuevo.');
    const user = statements.userByName.get(username);
    if (!user || !user.password_hash.startsWith('scrypt:')) {
      recordFailure(username, now);
      throw new Error('Usuario o contraseña incorrectos.');
    }
    const [, saltHex, hashHex] = user.password_hash.split(':');
    const computed = await scrypt(password, Buffer.from(saltHex, 'hex'), 64);
    const expected = Buffer.from(hashHex, 'hex');
    if (computed.length !== expected.length || !timingSafeEqual(computed, expected)) {
      recordFailure(username, now);
      throw new Error('Usuario o contraseña incorrectos.');
    }
    loginFailures.delete(username.toLowerCase());
    issueSession(user.id);
    return { success: true, username: user.username };
  });
  ipcMain.handle('auth:logout', (event) => { assertTrusted(event); clearSession(); return { success: true }; });
  ipcMain.handle('data:load', (event) => {
    assertTrusted(event);
    assertDataAccess();
    const rows = parseState();
    const inventoryRows = sqlite.prepare('SELECT id,payload,updated_at FROM inventory_products ORDER BY updated_at DESC').all();
    const documentsRows = sqlite.prepare('SELECT id,payload,updated_at FROM planilla_documents ORDER BY updated_at DESC').all();
    return { state: rows, inventory: inventoryRows.map(row=>JSON.parse(row.payload)), documents: documentsRows.map(row=>JSON.parse(row.payload)) };
  });
  ipcMain.handle('data:save', (event, args) => {
    assertTrusted(event);
    assertDataAccess();
    saveState(String(args?.key || ''), args?.value);
    return { saved: true };
  });
  ipcMain.handle('inventory:apply-planilla-movement', (event, input) => {
    assertTrusted(event); assertDataAccess();
    const id=String(input?.operationId||'').trim(), productId=String(input?.productId||'').trim();
    const date=String(input?.date||''), type=String(input?.type||''), operationKind=String(input?.operationKind||''), note=String(input?.note||'').trim();
    const quantity=Number(input?.quantity), unitCost=Number(input?.unitCost);
    const hasUsdPurchase=input?.purchaseUsd!==undefined||input?.purchaseRate!==undefined||input?.purchaseRateDate!==undefined;
    const purchaseUsd=hasUsdPurchase?Number(input?.purchaseUsd):null, purchaseRate=hasUsdPurchase?Number(input?.purchaseRate):null, purchaseRateDate=hasUsdPurchase?String(input?.purchaseRateDate||''):'';
    if(!id||!productId||!isValidIsoDate(date)||date>localDateString()||!['opening','receipt','sale','consumption','withdrawal','adjustment_in','adjustment_out'].includes(type)||!operationKind||note.length<3||!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(unitCost)||unitCost<0) throw new Error('Movimiento inválido. Verifique fecha, tipo, cantidad y costo.');
    if(hasUsdPurchase){
      if(type!=='receipt'||!Number.isFinite(purchaseUsd)||purchaseUsd<=0||!Number.isFinite(purchaseRate)||purchaseRate<=0||!isValidIsoDate(purchaseRateDate)||purchaseRateDate>localDateString()||purchaseRateDate!==date) throw new Error('La compra en USD requiere precio USD, tasa Bs/USD y fecha válida de aplicación coincidente con la fecha de compra.');
      const expectedBs=Math.round((purchaseUsd*purchaseRate+Number.EPSILON)*100)/100;
      if(Math.abs(expectedBs-unitCost)>0.01) throw new Error('El precio en Bs no coincide con el resultado de precio USD × tasa aplicada.');
    }
    return transaction(()=>{
      const previous=sqlite.prepare('SELECT id FROM inventory_operations WHERE id=?').get(id);
      const stored=sqlite.prepare("SELECT value FROM app_state WHERE key='inventory'").get();
      const inventory=stored?JSON.parse(stored.value):[];
      if(!Array.isArray(inventory)) throw new Error('El inventario local no tiene un formato válido.');
      const index=inventory.findIndex(p=>p&&p.id===productId);
      if(index<0) throw new Error('El producto ya no existe en el Inventario.');
      if(previous){const savedDraft=sqlite.prepare("SELECT value FROM app_state WHERE key='draft'").get();return {saved:true,duplicate:true,inventory,draft:savedDraft?JSON.parse(savedDraft.value):input?.draft};}
      const product=inventory[index];
      if(product.conversionPendiente || product.costoMoneda === 'USD') throw new Error('Este producto tiene costo en USD pendiente de conversión. Convierta su costo a bolívares antes de registrar compras, salidas o existencia inicial.');
      const baseline=sqlite.prepare('SELECT start_date,opening_quantity,unit_cost FROM inventory_ledger_baselines WHERE product_id=?').get(productId);
      let updated;
      let openingBalance=0;
      let openingUnitCost=Number(baseline?.unit_cost||0);
      if(type==='opening'){
        if(baseline) throw new Error('La existencia inicial ya fue registrada. No se puede duplicar la apertura.');
        const entradas=[{id:'opening-'+id,fecha:date,unidades:quantity,costoUnitario:unitCost,nota:note||'Existencia inicial'}];
        updated={...product,stock:quantity,costoUnit:unitCost,cpp:unitCost,entradas,updatedAt:new Date().toISOString()};
        sqlite.prepare('INSERT INTO inventory_ledger_baselines(product_id,product_code,product_description,start_date,opening_quantity,unit_cost,note) VALUES(?,?,?,?,?,?,?)').run(productId,String(product.codigo||''),String(product.descripcion||''),date,quantity,unitCost,note||'Existencia inicial desde Planilla Oficial');
        openingBalance=quantity;
        openingUnitCost=unitCost;
      } else {
        if(!baseline) throw new Error('Registre primero la existencia inicial desde Planilla Oficial.');
        if(date<baseline.start_date) throw new Error('La fecha no puede ser anterior a la existencia inicial.');
        const incoming=['receipt','adjustment_in'].includes(type);
        const outgoing=!incoming;
        const stock=Number(product.stock||0);
        if(outgoing&&stock+0.00001<quantity) throw new Error('Stock insuficiente. Disponible: '+stock+'. No se permiten existencias negativas.');
        const delta=outgoing?-quantity:quantity;
        const days=sqlite.prepare("SELECT movement_date,SUM(CASE WHEN movement_type IN ('receipt','adjustment_in') THEN quantity ELSE -quantity END) AS delta FROM inventory_ledger_movements WHERE product_id=? AND movement_date>=? GROUP BY movement_date ORDER BY movement_date").all(productId,baseline.start_date);
        // La apertura del día es el saldo acumulado hasta el día anterior.
        const prior=sqlite.prepare("SELECT movement_type,quantity,unit_cost FROM inventory_ledger_movements WHERE product_id=? AND movement_date>=? AND movement_date<? ORDER BY movement_date,created_at,id").all(productId,baseline.start_date,date);
        openingBalance=Number(baseline.opening_quantity);
        let weightedUnits=openingBalance, weightedCost=openingBalance*Number(baseline.unit_cost||0);
        for(const movement of prior){const q=Number(movement.quantity);if(['receipt','adjustment_in'].includes(movement.movement_type)){openingBalance+=q;weightedUnits+=q;weightedCost+=q*Number(movement.unit_cost||0);}else openingBalance-=q;}
        openingBalance=Math.round((openingBalance+Number.EPSILON)*100)/100;
        if(weightedUnits>0) openingUnitCost=Math.round((weightedCost/weightedUnits+Number.EPSILON)*100)/100;
        let balance=Number(baseline.opening_quantity);
        for(const day of days)if(day.movement_date<=date)balance+=Number(day.delta);
        if(balance+delta < -0.00001)throw new Error('El movimiento dejaría el Kardex negativo para la fecha indicada.');
        let future=balance+delta;
        for(const day of days)if(day.movement_date>date){future+=Number(day.delta);if(future < -0.00001)throw new Error('El movimiento retroactivo dejaría saldo negativo el '+day.movement_date+'.');}
        let entradas=Array.isArray(product.entradas)?[...product.entradas]:[];
        let costoUnit=Number(product.costoUnit||0),cpp=Number(product.cpp||costoUnit);
        if(type==='receipt'){
          entradas.push({id:'purchase-'+id,fecha:date,unidades:quantity,costoUnitario:unitCost,nota:note||'Compra desde Planilla Oficial',...(hasUsdPurchase?{costoUsdOriginal:purchaseUsd,tasaAplicada:purchaseRate,fechaTasa:purchaseRateDate}:{})});
          // El CPP debe partir de la existencia inicial del Kardex, incluso cuando se registró
          // mediante la carga masiva (que deliberadamente no modifica los datos maestros).
          const costBaseline=sqlite.prepare('SELECT start_date,opening_quantity,unit_cost FROM inventory_ledger_baselines WHERE product_id=?').get(productId);
          let weightedUnits=Number(costBaseline?.opening_quantity||0);
          let weightedTotal=weightedUnits*Number(costBaseline?.unit_cost||0);
          if(costBaseline){
            const receipts=sqlite.prepare("SELECT quantity,unit_cost FROM inventory_ledger_movements WHERE product_id=? AND movement_date>=? AND movement_type IN ('receipt','adjustment_in')").all(productId,costBaseline.start_date);
            for(const movement of receipts){
              const received=Number(movement.quantity),receivedCost=Number(movement.unit_cost||0);
              if(Number.isFinite(received)&&received>0&&Number.isFinite(receivedCost)&&receivedCost>=0){
                weightedUnits+=received;
                weightedTotal+=received*receivedCost;
              }
            }
          }
          weightedUnits+=quantity;
          weightedTotal+=quantity*unitCost;
          cpp=weightedUnits>0?Math.round((weightedTotal/weightedUnits+Number.EPSILON)*100)/100:unitCost;
          costoUnit=unitCost;
        }
        updated={...product,stock:Math.round((stock+delta+Number.EPSILON)*100)/100,costoUnit,cpp,entradas,updatedAt:new Date().toISOString()};
        sqlite.prepare('INSERT INTO inventory_ledger_movements(id,product_id,movement_date,movement_type,quantity,unit_cost,note,source_document) VALUES(?,?,?,?,?,?,?,?)').run(id,productId,date,type,quantity,unitCost,note,operationKind);
      }
      inventory[index]=updated;
      let savedDraft=input?.draft&&typeof input.draft==='object'?JSON.parse(JSON.stringify(input.draft)):null;
      if(savedDraft&&Array.isArray(savedDraft.rows)){
        let row=savedDraft.rows.find(r=>r&&(r.productId===productId||(r.codigo===String(product.codigo||'')&&r.descripcion===String(product.descripcion||''))));
        if(!row){row={id:'ledger-'+productId,productId,codigo:String(product.codigo||''),descripcion:String(product.descripcion||''),existenciaInicial:{unid:null,costoUnit:null,costoTotal:null},entradas:{unid:null,costoUnit:null,costoTotal:null},salidas:{unid:null,costoUnit:null,costoTotal:null},autoconsumo:{unid:null,costoUnit:null,costoTotal:null},retiros:{unid:null,total:null},inventarioFinal:{unid:null,costoUnit:null,costoTotal:null}};savedDraft.rows.push(row);}
        row.productId=productId;
        row.existenciaInicial={unid:openingBalance,costoUnit:openingUnitCost,costoTotal:Math.round((openingBalance*openingUnitCost+Number.EPSILON)*100)/100};
        const finalUnits=Math.round(((openingBalance+Number(row.entradas?.unid||0)-Number(row.salidas?.unid||0)-Number(row.autoconsumo?.unid||0)-Number(row.retiros?.unid||0))+Number.EPSILON)*100)/100;
        const finalCost=Number(row.inventarioFinal?.costoUnit??openingUnitCost);
        row.inventarioFinal={unid:finalUnits,costoUnit:finalCost,costoTotal:Math.round((finalUnits*finalCost+Number.EPSILON)*100)/100};
      }
      statements.saveState.run('inventory',JSON.stringify(inventory));
      if(savedDraft) statements.saveState.run('draft',JSON.stringify(savedDraft));
      sqlite.prepare('INSERT INTO inventory_operations(id,product_id,operation_type) VALUES(?,?,?)').run(id,productId,operationKind);
      return {saved:true,duplicate:false,inventory,draft:savedDraft};
    });
  });
  ipcMain.handle('inventory:convert-usd-costs', (event, input) => {
    assertTrusted(event); assertDataAccess();
    const rawItems = Array.isArray(input?.items) ? input.items : [];
    if (!rawItems.length || rawItems.length > 5000) throw new Error('Seleccione al menos un producto con costo USD pendiente.');
    const items = rawItems.map(item => ({
      productId: String(item?.productId || '').trim(),
      rate: Number(item?.rate),
      date: String(item?.date || '')
    }));
    if (items.some(item => !item.productId || !Number.isFinite(item.rate) || item.rate <= 0 || !isValidIsoDate(item.date) || item.date > localDateString())) {
      throw new Error('Cada producto requiere una tasa Bs/USD mayor que cero y una fecha válida no futura.');
    }
    if (new Set(items.map(item => item.productId)).size !== items.length) throw new Error('Hay productos repetidos en la solicitud de conversión.');
    return transaction(() => {
      const stored = sqlite.prepare("SELECT value FROM app_state WHERE key='inventory'").get();
      const inventory = stored ? JSON.parse(stored.value) : [];
      if (!Array.isArray(inventory)) throw new Error('El inventario local no tiene un formato válido.');
      const selected = items.map(item => {
        const index = inventory.findIndex(product => product && product.id === item.productId);
        if (index < 0) throw new Error('Uno de los productos seleccionados ya no existe en el inventario.');
        const product = inventory[index];
        if (!(product.conversionPendiente === true && (product.costoMoneda === 'USD' || Number.isFinite(Number(product.costoUsdOriginal))))) {
          throw new Error('"' + String(product.descripcion || product.codigo || item.productId) + '" no tiene una conversión USD pendiente. No se modificó ningún producto.');
        }
        if (sqlite.prepare('SELECT product_id FROM inventory_ledger_baselines WHERE product_id=?').get(item.productId) ||
            sqlite.prepare('SELECT id FROM inventory_operations WHERE product_id=? LIMIT 1').get(item.productId)) {
          throw new Error('"' + String(product.descripcion || product.codigo || item.productId) + '" ya tiene movimientos. No se puede cambiar retroactivamente su costo de importación.');
        }
        const usd = Number(product.costoUsdOriginal);
        if (!Number.isFinite(usd) || usd < 0) throw new Error('El costo original USD de "' + String(product.descripcion || item.productId) + '" no es válido.');
        return { ...item, index, usd };
      });
      const now = new Date().toISOString();
      for (const item of selected) {
        const costBs = Math.round((item.usd * item.rate + Number.EPSILON) * 100) / 100;
        inventory[item.index] = {
          ...inventory[item.index],
          costoUnit: costBs,
          cpp: costBs,
          costoMoneda: 'BS',
          conversionPendiente: false,
          tasaConversion: item.rate,
          fechaConversion: item.date,
          updatedAt: now
        };
      }
      statements.saveState.run('inventory', JSON.stringify(inventory));
      return { saved: true, convertedCount: selected.length, inventory, productIds: selected.map(item => item.productId) };
    });
  });
  ipcMain.handle('inventory:bulk-opening', (event, input) => {
    assertTrusted(event); assertDataAccess();
    const productIds = Array.isArray(input?.productIds) ? [...new Set(input.productIds.map(value => String(value || '').trim()).filter(Boolean))] : [];
    const date = String(input?.date || '');
    const costBasis = String(input?.costBasis || 'cpp');
    const batchId = String(input?.batchId || '').trim();
    const note = String(input?.note || 'Existencia inicial cargada en bloque').trim().slice(0, 300);
    const allowZero = input?.allowZero === true;
    if (!productIds.length || productIds.length > 5000 || !batchId || !isValidIsoDate(date) || date > localDateString() || !['cpp','precio_costo'].includes(costBasis)) {
      throw new Error('Solicitud de existencia inicial inválida. Verifique selección, fecha y costo.');
    }
    return transaction(() => {
      const stored = sqlite.prepare("SELECT value FROM app_state WHERE key='inventory'").get();
      const inventory = stored ? JSON.parse(stored.value) : [];
      if (!Array.isArray(inventory)) throw new Error('El inventario local no tiene un formato válido.');
      const selected = productIds.map(productId => {
        const product = inventory.find(item => item && item.id === productId);
        if (!product) throw new Error('Uno de los productos seleccionados ya no existe en el inventario.');
        if (sqlite.prepare('SELECT product_id FROM inventory_ledger_baselines WHERE product_id=?').get(productId) || sqlite.prepare("SELECT id FROM inventory_operations WHERE product_id=? AND operation_type='opening' LIMIT 1").get(productId)) {
          throw new Error('La operación fue cancelada: "' + String(product.descripcion || product.codigo || productId) + '" ya tiene existencia inicial registrada.');
        }
        if (product.conversionPendiente || product.costoMoneda === 'USD') throw new Error('No se puede registrar EXISTENCIA INICIAL: convierta primero el costo USD de "' + String(product.descripcion || product.codigo || productId) + '" a bolívares.');
        const quantity = Number(product.stock);
        const unitCost = Number(costBasis === 'cpp' ? product.cpp : product.costoUnit);
        if (!Number.isFinite(quantity) || quantity < 0 || (!allowZero && quantity === 0) || !Number.isFinite(unitCost) || unitCost < 0) {
          throw new Error('"' + String(product.descripcion || product.codigo || productId) + '" debe tener existencia no negativa y costo válido.');
        }
        return { product, productId, quantity, unitCost };
      });
      const rawDraft = sqlite.prepare("SELECT value FROM app_state WHERE key='draft'").get();
      const draft = rawDraft ? JSON.parse(rawDraft.value) : { id: 'draft-' + batchId, updatedAt: new Date().toISOString(), header: {}, rows: [] };
      if (!draft || typeof draft !== 'object' || !Array.isArray(draft.rows)) throw new Error('La planilla actual no tiene un formato válido.');
      const now = new Date().toISOString();
      for (const item of selected) {
        const { product, productId, quantity, unitCost } = item;
        sqlite.prepare('INSERT INTO inventory_ledger_baselines(product_id,product_code,product_description,start_date,opening_quantity,unit_cost,note) VALUES(?,?,?,?,?,?,?)')
          .run(productId, String(product.codigo || ''), String(product.descripcion || ''), date, quantity, unitCost, note);
        sqlite.prepare('INSERT INTO inventory_operations(id,product_id,operation_type) VALUES(?,?,?)')
          .run(batchId + ':' + productId, productId, 'opening');
        let row = draft.rows.find(candidate => candidate && (candidate.productId === productId || (candidate.codigo === String(product.codigo || '') && candidate.descripcion === String(product.descripcion || ''))));
        if (!row) {
          row = { id: 'ledger-' + productId, productId, codigo: String(product.codigo || ''), descripcion: String(product.descripcion || ''),
            existenciaInicial: { unid: null, costoUnit: null, costoTotal: null }, entradas: { unid: null, costoUnit: null, costoTotal: null },
            salidas: { unid: null, costoUnit: null, costoTotal: null }, autoconsumo: { unid: null, costoUnit: null, costoTotal: null },
            retiros: { unid: null, total: null }, inventarioFinal: { unid: null, costoUnit: null, costoTotal: null } };
          draft.rows.push(row);
        }
        row.productId = productId;
        row.codigo = String(product.codigo || '');
        row.descripcion = String(product.descripcion || '');
        row.existenciaInicial = { unid: quantity, costoUnit: unitCost, costoTotal: Math.round((quantity * unitCost + Number.EPSILON) * 100) / 100 };
        const finalUnits = Math.round((quantity + Number(row.entradas?.unid || 0) - Number(row.salidas?.unid || 0) - Number(row.autoconsumo?.unid || 0) - Number(row.retiros?.unid || 0) + Number.EPSILON) * 100) / 100;
        const finalCost = Number(row.inventarioFinal?.costoUnit ?? unitCost);
        row.inventarioFinal = { unid: finalUnits, costoUnit: finalCost, costoTotal: Math.round((finalUnits * finalCost + Number.EPSILON) * 100) / 100 };
      }
      draft.updatedAt = now;
      statements.saveState.run('draft', JSON.stringify(draft));
      return { saved: true, createdCount: selected.length, inventory, draft, productIds };
    });
  });

  ipcMain.handle('inventory:delete-product', (event, input) => {
    assertTrusted(event); assertDataAccess();
    const productId = String(input?.productId || '').trim();
    if (!productId) throw new Error('Producto inválido.');
    return transaction(() => {
      const baseline = sqlite.prepare('SELECT product_id FROM inventory_ledger_baselines WHERE product_id=?').get(productId);
      const movement = sqlite.prepare('SELECT id FROM inventory_ledger_movements WHERE product_id=? LIMIT 1').get(productId);
      const operation = sqlite.prepare('SELECT id FROM inventory_operations WHERE product_id=? LIMIT 1').get(productId);
      if (baseline || movement || operation) {
        throw new Error('No se puede eliminar este producto porque tiene apertura o movimientos en el Kardex. Conserva la ficha para proteger su historial.');
      }
      const stored = sqlite.prepare("SELECT value FROM app_state WHERE key='inventory'").get();
      const inventory = stored ? JSON.parse(stored.value) : [];
      if (!Array.isArray(inventory)) throw new Error('El inventario local no tiene un formato válido.');
      const exists = inventory.some(product => product && product.id === productId);
      if (!exists) return { deleted: false, inventory };
      const nextInventory = inventory.filter(product => !product || product.id !== productId);
      statements.saveState.run('inventory', JSON.stringify(nextInventory));
      return { deleted: true, inventory: nextInventory };
    });
  });

  ipcMain.handle('ledger:list', (event) => {
    assertTrusted(event); assertDataAccess();
    const baselines = sqlite.prepare('SELECT product_id,product_code,product_description,start_date,opening_quantity,unit_cost,note,created_at,updated_at FROM inventory_ledger_baselines ORDER BY product_description COLLATE NOCASE').all();
    const movements = sqlite.prepare('SELECT id,product_id,movement_date,movement_type,quantity,unit_cost,note,source_document,created_at FROM inventory_ledger_movements ORDER BY movement_date,created_at,id').all();
    return { baselines, movements };
  });
  ipcMain.handle('data:integrity', (event) => {
    assertTrusted(event);
    assertSession();
    const rows = integrity();
    const ok = rows.length > 0 && rows.every(row => row.integrity_check === 'ok');
    return { ok, checkedAt: new Date().toISOString(), message: ok ? 'SQLite está íntegra.' : 'SQLite reportó inconsistencias.' };
  });
  ipcMain.handle('data:factory-reset', (event) => {
    assertTrusted(event);
    assertSession();
    sqlite.exec('PRAGMA secure_delete=ON');
    transaction(() => {
      sqlite.exec('DELETE FROM sessions; DELETE FROM app_users; DELETE FROM app_state; DELETE FROM planilla_documents; DELETE FROM inventory_products; DELETE FROM inventory_ledger_baselines; DELETE FROM inventory_ledger_movements; DELETE FROM inventory_operations; DELETE FROM telemetry_events;');
      sqlite.exec("DELETE FROM sqlite_sequence WHERE name IN ('app_users','telemetry_events')");
    });
    sessionToken = null;
    loginFailures.clear();
    try { fs.unlinkSync(SESSION_FILE); } catch {}
    try { sqlite.exec('VACUUM'); checkpoint(); } catch (error) { console.error('[factory-reset-vacuum]', error); }
    try { sqlite.close(); } catch (error) { console.error('[factory-reset-close]', error); }
    for (const file of [dbPath, dbPath + '-wal', dbPath + '-shm', legacyPath, legacyPath + '-wal', legacyPath + '-shm']) {
      try { fs.unlinkSync(file); } catch (error) { if (error?.code !== 'ENOENT') console.error('[factory-reset-file]', file, error); }
    }
    // The encrypted licensing state is intentionally outside SQLite and is preserved.
    setTimeout(() => { app.relaunch(); app.exit(0); }, 350);
    return { success: true, restarting: true, licensePreserved: true };
  });

  ipcMain.handle('data:restore', async (event) => {
    assertTrusted(event);
    assertSession();
    const picked = await dialog.showOpenDialog({ title: 'Seleccionar respaldo de Planilla Art.177', properties: ['openFile'], filters: [{ name: 'SQLite Database', extensions: ['sqlite3','db'] }] });
    if (picked.canceled || !picked.filePaths?.[0]) return { canceled: true };
    const sourcePath = path.resolve(picked.filePaths[0]);
    if (sourcePath === path.resolve(dbPath) || sourcePath === path.resolve(dbPath + '-wal') || sourcePath === path.resolve(dbPath + '-shm')) throw new Error('Seleccione un archivo de respaldo externo, no la base activa.');
    const stagingPath = path.join(dataDir, 'restore-validation-' + randomBytes(8).toString('hex') + '.sqlite3');
    let candidate;
    try {
      fs.copyFileSync(sourcePath, stagingPath);
      candidate = new DatabaseSync(stagingPath, { readOnly: true });
      const check = candidate.prepare('PRAGMA integrity_check').all();
      if (!check.length || check.some(row => row.integrity_check !== 'ok')) throw new Error('El respaldo seleccionado tiene errores de integridad SQLite.');
      const tables = new Set(candidate.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name));
      const required = ['app_users','app_state','planilla_documents','inventory_products','sessions','inventory_ledger_baselines','inventory_ledger_movements','inventory_operations'];
      const missing = required.filter(name => !tables.has(name));
      if (missing.length) throw new Error('El archivo no corresponde a una copia compatible de Planilla Art.177. Faltan tablas: ' + missing.join(', '));
      // Validate the schema before touching the live database. Older/incomplete SQLite
      // files may contain table names but lack columns required by this app version.
      const requiredColumns = {
        app_users: ['id','username','password_hash','created_at'],
        app_state: ['key','value'],
        planilla_documents: ['id','payload','updated_at'],
        inventory_products: ['id','payload','updated_at'],
        sessions: ['token_hash','user_id','expires_at'],
        inventory_ledger_baselines: ['product_id','product_code','product_description','start_date','opening_quantity','unit_cost','note','created_at','updated_at'],
        inventory_ledger_movements: ['id','product_id','movement_date','movement_type','quantity','unit_cost','note','source_document','created_at'],
        inventory_operations: ['id','product_id','operation_type']
      };
      const schemaErrors = [];
      for (const [table, expectedColumns] of Object.entries(requiredColumns)) {
        const actualColumns = new Set(candidate.prepare('PRAGMA table_info(' + table + ')').all().map(column => column.name));
        const absent = expectedColumns.filter(column => !actualColumns.has(column));
        if (absent.length) schemaErrors.push(table + ': ' + absent.join(', '));
      }
      if (schemaErrors.length) throw new Error('El respaldo no es compatible con esta versión de Planilla Art.177. Faltan columnas: ' + schemaErrors.join('; '));
      // Check stored JSON payloads too, so a structurally valid but malformed backup
      // is rejected before creating the pre-restore snapshot or swapping files.
      for (const table of ['app_state','planilla_documents','inventory_products']) {
        const rows = candidate.prepare('SELECT value FROM app_state').all();
        if (table === 'app_state') {
          for (const row of rows) { try { JSON.parse(row.value); } catch { throw new Error('El respaldo contiene datos de estado dañados y no puede restaurarse.'); } }
        } else {
          const payloadRows = candidate.prepare('SELECT payload FROM ' + table).all();
          for (const row of payloadRows) { try { JSON.parse(row.payload); } catch { throw new Error('El respaldo contiene registros dañados en ' + table + ' y no puede restaurarse.'); } }
        }
      }
      candidate.close();
      candidate = null;
      const backupDir = path.join(dataDir, 'backups');
      fs.mkdirSync(backupDir, { recursive: true });
      const beforePath = path.join(backupDir, 'Planilla-Art177-pre-restauracion-' + new Date().toISOString().replace(/[:.]/g,'-') + '.sqlite3');
      sqlite.exec("VACUUM INTO '" + beforePath.replace(/'/g,"''") + "'");
      checkpoint();
      // Prepare and verify the replacement before closing the live database.
      const replacementPath = dbPath + '.restore-new';
      const rollbackPath = dbPath + '.restore-rollback';
      fs.copyFileSync(stagingPath, replacementPath);
      let replacement;
      try {
        replacement = new DatabaseSync(replacementPath, { readOnly: true });
        const replacementCheck = replacement.prepare('PRAGMA integrity_check').all();
        if (!replacementCheck.length || replacementCheck.some(row => row.integrity_check !== 'ok')) {
          throw new Error('La copia preparada para restauración no superó la integridad SQLite.');
        }
      } finally {
        try { replacement?.close(); } catch {}
      }
      try { fs.unlinkSync(rollbackPath); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
      sqlite.close();
      let previousMoved = false;
      let replacementInstalled = false;
      try {
        fs.renameSync(dbPath, rollbackPath);
        previousMoved = true;
        fs.renameSync(replacementPath, dbPath);
        replacementInstalled = true;
        for (const suffix of ['-wal','-shm']) {
          try { fs.unlinkSync(dbPath + suffix); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
        }
        try { fs.unlinkSync(SESSION_FILE); } catch {}
        sessionToken = null;
        setTimeout(() => { app.relaunch(); app.exit(0); }, 350);
        return { restored: true, restarting: true, preRestoreBackup: beforePath };
      } catch (installError) {
        // Restore the prior DB file if any step after closing SQLite fails.
        try {
          if (replacementInstalled) fs.unlinkSync(dbPath);
          if (previousMoved && fs.existsSync(rollbackPath)) fs.renameSync(rollbackPath, dbPath);
          for (const suffix of ['-wal','-shm']) {
            try { fs.unlinkSync(dbPath + suffix); } catch {}
          }
        } catch (rollbackError) {
          console.error('[restore-rollback]', rollbackError);
        }
        // The module's SQLite handle is closed; restart so local-db reopens whichever DB was recovered.
        setTimeout(() => { app.relaunch(); app.exit(1); }, 350);
        throw new Error('Falló la instalación del respaldo. Se intentó recuperar la base anterior y la aplicación se reiniciará. Detalle: ' + installError.message);
      } finally {
        try { fs.unlinkSync(replacementPath); } catch {}
      }
    } catch (error) {
      try { candidate?.close(); } catch {}
      throw error;
    } finally {
      try { fs.unlinkSync(stagingPath); } catch {}
    }
  });
  ipcMain.handle('data:backup', async (event) => {
    assertTrusted(event);
    assertSession();
    const checks = integrity();
    if (!checks.length || checks.some(row=>row.integrity_check !== 'ok')) throw new Error('SQLite no superó la verificación de integridad. No se generó respaldo.');
    const result = await dialog.showSaveDialog({ title: 'Guardar copia de seguridad de Planilla Art.177', defaultPath: path.join(app.getPath('downloads'), 'Planilla-Art177-backup-' + new Date().toISOString().slice(0,10) + '.sqlite3'), filters: [{ name: 'SQLite Database', extensions: ['sqlite3','db'] }] });
    if (result.canceled || !result.filePath) return { canceled: true };
    const targetPath = path.resolve(result.filePath);
    const protectedDatabasePaths = [dbPath, dbPath + '-wal', dbPath + '-shm', legacyPath, legacyPath + '-wal', legacyPath + '-shm'].map(file => path.resolve(file));
    if (protectedDatabasePaths.includes(targetPath)) {
      throw new Error('El respaldo no puede sobrescribir la base de datos activa, sus archivos auxiliares ni la base heredada.');
    }
    // VACUUM INTO creates a transactionally consistent standalone snapshot, including committed WAL data.
    // Copying dbPath after a checkpoint is unsafe because writes may reach the WAL while the save dialog is open.
    const snapshotPath = targetPath + '.snapshot-' + randomBytes(8).toString('hex');
    try {
      const escapedSnapshotPath = snapshotPath.replace(/'/g, "''");
      sqlite.exec("VACUUM INTO '" + escapedSnapshotPath + "'");
      fs.copyFileSync(snapshotPath, targetPath);
      return { saved: true, filePath: targetPath };
    } finally {
      try { fs.unlinkSync(snapshotPath); } catch {}
    }
  });
}
function recordFailure(username, now) {
  const key=username.toLowerCase();
  const prev=loginFailures.get(key);
  const state=!prev || now-prev.windowStart>LOGIN_WINDOW
    ? { count: 1, windowStart: now, lockedUntil: 0 }
    : { ...prev, count: prev.count+1 };
  if(state.count>=LOGIN_LIMIT) state.lockedUntil=now+LOGIN_LOCK;
  loginFailures.set(key,state);
}
function shutdownDataService() { try { if(autoBackupTimer) clearInterval(autoBackupTimer); createAutomaticBackup(); checkpoint(); sqlite.close(); } catch(error) { console.error('[data-shutdown]',error); } }
module.exports = { registerDataIpc, checkLicense, trialStart, shutdownDataService };
