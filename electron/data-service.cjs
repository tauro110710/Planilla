'use strict';
const { app, ipcMain, dialog } = require('electron');
const { promisify } = require('node:util');
const { scrypt: scryptCallback, randomBytes, createHash, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { sqlite, dbPath, dataDir, statements, transaction, integrity, checkpoint } = require('./local-db.cjs');
const scrypt = promisify(scryptCallback);

const SESSION_FILE = path.join(dataDir, 'session.enc');
const SESSION_DAYS = 30;
const LOGIN_WINDOW = 15 * 60 * 1000;
const LOGIN_LOCK = 15 * 60 * 1000;
const LOGIN_LIMIT = 5;
const loginFailures = new Map();
let sessionToken = null;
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
    const date=String(input?.date||''), type=String(input?.type||''), note=String(input?.note||'').trim();
    const quantity=Number(input?.quantity), unitCost=Number(input?.unitCost);
    if(!id||!productId||!isValidIsoDate(date)||date>localDateString()||!['opening','receipt','sale','consumption','withdrawal'].includes(type)||!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(unitCost)||unitCost<0) throw new Error('Movimiento inválido. Verifique fecha, tipo, cantidad y costo.');
    return transaction(()=>{
      const previous=sqlite.prepare('SELECT id FROM inventory_operations WHERE id=?').get(id);
      const stored=sqlite.prepare("SELECT value FROM app_state WHERE key='inventory'").get();
      const inventory=stored?JSON.parse(stored.value):[];
      if(!Array.isArray(inventory)) throw new Error('El inventario local no tiene un formato válido.');
      const index=inventory.findIndex(p=>p&&p.id===productId);
      if(index<0) throw new Error('El producto ya no existe en el Inventario.');
      if(previous){const savedDraft=sqlite.prepare("SELECT value FROM app_state WHERE key='draft'").get();return {saved:true,duplicate:true,inventory,draft:savedDraft?JSON.parse(savedDraft.value):input?.draft};}
      const product=inventory[index];
      const baseline=sqlite.prepare('SELECT start_date,opening_quantity FROM inventory_ledger_baselines WHERE product_id=?').get(productId);
      let updated;
      if(type==='opening'){
        if(baseline) throw new Error('La existencia inicial ya fue registrada. No se puede duplicar la apertura.');
        const entradas=[...(Array.isArray(product.entradas)?product.entradas:[]),{id:'opening-'+id,fecha:date,unidades:quantity,costoUnitario:unitCost,nota:note||'Existencia inicial'}];
        updated={...product,stock:quantity,costoUnit:unitCost,cpp:unitCost,entradas,updatedAt:new Date().toISOString()};
        sqlite.prepare('INSERT INTO inventory_ledger_baselines(product_id,product_code,product_description,start_date,opening_quantity,unit_cost,note) VALUES(?,?,?,?,?,?,?)').run(productId,String(product.codigo||''),String(product.descripcion||''),date,quantity,unitCost,note||'Existencia inicial desde Planilla Oficial');
      } else {
        if(!baseline) throw new Error('Registre primero la existencia inicial desde Planilla Oficial.');
        if(date<baseline.start_date) throw new Error('La fecha no puede ser anterior a la existencia inicial.');
        const outgoing=type!=='receipt';
        const stock=Number(product.stock||0);
        if(outgoing&&stock+0.00001<quantity) throw new Error('Stock insuficiente. Disponible: '+stock+'. No se permiten existencias negativas.');
        const delta=outgoing?-quantity:quantity;
        const days=sqlite.prepare("SELECT movement_date,SUM(CASE WHEN movement_type IN ('receipt','adjustment_in') THEN quantity ELSE -quantity END) AS delta FROM inventory_ledger_movements WHERE product_id=? AND movement_date>=? GROUP BY movement_date ORDER BY movement_date").all(productId,baseline.start_date);
        let balance=Number(baseline.opening_quantity);
        for(const day of days)if(day.movement_date<=date)balance+=Number(day.delta);
        if(balance+delta < -0.00001)throw new Error('El movimiento dejaría el Kardex negativo para la fecha indicada.');
        let future=balance+delta;
        for(const day of days)if(day.movement_date>date){future+=Number(day.delta);if(future < -0.00001)throw new Error('El movimiento retroactivo dejaría saldo negativo el '+day.movement_date+'.');}
        let entradas=Array.isArray(product.entradas)?[...product.entradas]:[];
        let costoUnit=Number(product.costoUnit||0),cpp=Number(product.cpp||costoUnit);
        if(type==='receipt'){
          entradas.push({id:'purchase-'+id,fecha:date,unidades:quantity,costoUnitario:unitCost,nota:note||'Compra desde Planilla Oficial'});
          const valid=entradas.filter(b=>b&&Number(b.unidades)>0&&Number.isFinite(Number(b.unidades))&&Number(b.costoUnitario)>=0&&Number.isFinite(Number(b.costoUnitario)));
          const units=valid.reduce((sum,b)=>sum+Number(b.unidades),0),total=valid.reduce((sum,b)=>sum+Number(b.unidades)*Number(b.costoUnitario),0);
          cpp=units>0?Math.round((total/units+Number.EPSILON)*100)/100:unitCost;costoUnit=unitCost;
        }
        updated={...product,stock:Math.round((stock+delta+Number.EPSILON)*100)/100,costoUnit,cpp,entradas,updatedAt:new Date().toISOString()};
        sqlite.prepare('INSERT INTO inventory_ledger_movements(id,product_id,movement_date,movement_type,quantity,unit_cost,note,source_document) VALUES(?,?,?,?,?,?,?,?)').run(id,productId,date,type,quantity,unitCost,note,'Planilla Oficial');
      }
      inventory[index]=updated;
      statements.saveState.run('inventory',JSON.stringify(inventory));
      if(input?.draft&&typeof input.draft==='object') statements.saveState.run('draft',JSON.stringify(input.draft));
      sqlite.prepare('INSERT INTO inventory_operations(id,product_id,operation_type) VALUES(?,?,?)').run(id,productId,type);
      return {saved:true,duplicate:false,inventory,draft:input?.draft||null};
    });
  });
  ipcMain.handle('ledger:list', (event) => {
    assertTrusted(event); assertDataAccess();
    const baselines = sqlite.prepare('SELECT product_id,product_code,product_description,start_date,opening_quantity,unit_cost,note,created_at,updated_at FROM inventory_ledger_baselines ORDER BY product_description COLLATE NOCASE').all();
    const movements = sqlite.prepare('SELECT id,product_id,movement_date,movement_type,quantity,unit_cost,note,source_document,created_at FROM inventory_ledger_movements ORDER BY movement_date,created_at,id').all();
    return { baselines, movements };
  });
  ipcMain.handle('ledger:set-baseline', (event, input) => {
    assertTrusted(event); assertDataAccess();
    const productId=String(input?.productId||'').trim(), code=String(input?.code||'').trim(), description=String(input?.description||'').trim(), date=String(input?.date||''), note=String(input?.note||'').trim();
    const quantity=Number(input?.quantity), cost=Number(input?.unitCost||0);
    if(!productId || !description || !isValidIsoDate(date) || date>localDateString() || !Number.isFinite(quantity) || quantity<0 || !Number.isFinite(cost) || cost<0) throw new Error('Datos de apertura inválidos.');
    return transaction(() => {
      if(sqlite.prepare('SELECT product_id FROM inventory_ledger_baselines WHERE product_id=?').get(productId)) throw new Error('La apertura ya está registrada. Corrija el saldo mediante un movimiento de ajuste, no reemplazando el punto inicial.');
      sqlite.prepare('INSERT INTO inventory_ledger_baselines(product_id,product_code,product_description,start_date,opening_quantity,unit_cost,note) VALUES(?,?,?,?,?,?,?)').run(productId,code,description,date,quantity,cost,note);
      return { saved:true };
    });
  });
  ipcMain.handle('ledger:add-movement', (event, input) => {
    assertTrusted(event); assertDataAccess();
    const id=String(input?.id||'').trim(), productId=String(input?.productId||'').trim(), date=String(input?.date||''), type=String(input?.type||''), note=String(input?.note||'').trim(), source=String(input?.sourceDocument||'').trim();
    const quantity=Number(input?.quantity), cost=Number(input?.unitCost||0);
    const allowed=new Set(['receipt','sale','consumption','withdrawal','adjustment_in','adjustment_out']);
    if(!id || !productId || !isValidIsoDate(date) || date>localDateString() || !allowed.has(type) || !Number.isFinite(quantity) || quantity<=0 || !Number.isFinite(cost) || cost<0) throw new Error('Movimiento inválido. Verifique fecha, tipo, cantidad y costo.');
    return transaction(() => {
      if(sqlite.prepare('SELECT id FROM inventory_ledger_movements WHERE id=?').get(id)) throw new Error('Este movimiento ya fue registrado (ID duplicado). No se volvió a aplicar.');
      const baseline=sqlite.prepare('SELECT start_date FROM inventory_ledger_baselines WHERE product_id=?').get(productId);
      if(!baseline) throw new Error('Debe registrar y conciliar la existencia inicial del producto antes de agregar movimientos.');
      if(date<baseline.start_date) throw new Error('La fecha del movimiento no puede ser anterior a la apertura del Kardex.');
      const baselineRow=sqlite.prepare('SELECT start_date,opening_quantity FROM inventory_ledger_baselines WHERE product_id=?').get(productId);
      const delta=['receipt','adjustment_in'].includes(type)?quantity:-quantity;
      const datedMovements=sqlite.prepare("SELECT movement_date, SUM(CASE WHEN movement_type IN ('receipt','adjustment_in') THEN quantity ELSE -quantity END) AS delta FROM inventory_ledger_movements WHERE product_id=? AND movement_date>=? GROUP BY movement_date ORDER BY movement_date").all(productId,baselineRow.start_date);
      let balanceAtDate=Number(baselineRow.opening_quantity);
      for(const day of datedMovements){ if(day.movement_date<=date) balanceAtDate+=Number(day.delta); }
      if(balanceAtDate+delta < -0.00001) throw new Error('Saldo Kardex insuficiente para la fecha. Disponible: '+balanceAtDate+'.');
      let futureBalance=balanceAtDate+delta;
      for(const day of datedMovements){ if(day.movement_date>date){ futureBalance+=Number(day.delta); if(futureBalance < -0.00001) throw new Error('Este movimiento retroactivo dejaría el Kardex negativo el '+day.movement_date+'. Saldo proyectado: '+futureBalance+'.'); } }
      sqlite.prepare('INSERT INTO inventory_ledger_movements(id,product_id,movement_date,movement_type,quantity,unit_cost,note,source_document) VALUES(?,?,?,?,?,?,?,?)').run(id,productId,date,type,quantity,cost,note,source);
      return { saved:true };
    });
  });
  ipcMain.handle('data:integrity', (event) => {
    assertTrusted(event);
    assertSession();
    const rows = integrity();
    const ok = rows.length > 0 && rows.every(row => row.integrity_check === 'ok');
    return { ok, checkedAt: new Date().toISOString(), message: ok ? 'SQLite está íntegra.' : 'SQLite reportó inconsistencias.' };
  });
  ipcMain.handle('data:backup', async (event) => {
    assertTrusted(event);
    assertSession();
    const checks = integrity();
    if (!checks.length || checks.some(row=>row.integrity_check !== 'ok')) throw new Error('SQLite no superó la verificación de integridad. No se generó respaldo.');
    checkpoint();
    const result = await dialog.showSaveDialog({ title: 'Guardar copia de seguridad de Planilla Art.177', defaultPath: path.join(app.getPath('downloads'), 'Planilla-Art177-backup-' + new Date().toISOString().slice(0,10) + '.sqlite3'), filters: [{ name: 'SQLite Database', extensions: ['sqlite3','db'] }] });
    if (result.canceled || !result.filePath) return { canceled: true };
    fs.copyFileSync(dbPath, result.filePath);
    return { saved: true, filePath: result.filePath };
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
function shutdownDataService() { try { checkpoint(); sqlite.close(); } catch {} }
module.exports = { registerDataIpc, checkLicense, trialStart, shutdownDataService };
