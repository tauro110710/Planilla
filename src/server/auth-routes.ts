import { Router, Request, Response } from 'express';
import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db, createFirstAdmin, findUser, getTrialStatus, hasAdmin, saveState } from './local-db.js';

const router = Router();
const scrypt = promisify(scryptCallback);
const SESSION_DAYS = 30;
const SESSION_COOKIE = 'planilla_session';
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;
const loginAttempts = new Map<string, { count: number; windowStart: number; lockedUntil: number }>();

function clientKey(req: Request) {
  return String(req.ip || req.socket.remoteAddress || 'local').slice(0, 80);
}
function loginLocked(key: string) {
  const state = loginAttempts.get(key);
  if (!state) return false;
  if (state.lockedUntil > Date.now()) return true;
  if (Date.now() - state.windowStart > LOGIN_WINDOW_MS) loginAttempts.delete(key);
  return false;
}
function recordLoginFailure(key: string) {
  const now = Date.now();
  const current = loginAttempts.get(key);
  const state = !current || now - current.windowStart > LOGIN_WINDOW_MS
    ? { count: 1, windowStart: now, lockedUntil: 0 }
    : { ...current, count: current.count + 1 };
  if (state.count >= LOGIN_MAX_ATTEMPTS) state.lockedUntil = now + LOGIN_LOCK_MS;
  loginAttempts.set(key, state);
}
function clearLoginFailures(key: string) {
  loginAttempts.delete(key);
}

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}
function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: SESSION_DAYS * 86400000 });
}
function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/' });
}
function sessionUser(req: Request): { id: number; username: string } | null {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;
  return db.prepare(`SELECT u.id, u.username FROM sessions s JOIN app_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at > ?`).get(hashToken(token), new Date().toISOString()) as { id: number; username: string } | undefined ?? null;
}
function event(name: string, payload: Record<string, unknown> = {}) {
  db.prepare('INSERT INTO telemetry_events (event_name, payload_json) VALUES (?,?)').run(name, JSON.stringify(payload));
}

router.get('/setup-status', (_req, res) => res.json({ setupRequired: !hasAdmin() }));
router.post('/setup-admin', async (req, res) => {
  const key = clientKey(req);
  if (loginLocked(key)) return res.status(429).json({ error: 'Demasiados intentos. Espere 15 minutos antes de intentar de nuevo.' });
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  if (hasAdmin()) return res.status(409).json({ error: 'La configuración inicial ya fue completada.' });
  if (username.length < 3 || username.length > 80) return res.status(400).json({ error: 'El usuario debe tener entre 3 y 80 caracteres.' });
  if (password.length < 10) return res.status(400).json({ error: 'La contraseña debe tener al menos 10 caracteres.' });
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64) as Buffer;
  const storedHash = `scrypt:${salt.toString('hex')}:${derived.toString('hex')}`;
  try {
    const adminId = createFirstAdmin(username, storedHash);
    if (!adminId) return res.status(409).json({ error: 'Ya existe un administrador.' });
    event('installation_setup_completed', { product: 'Planilla177', version: 'unknown' });
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').run(hashToken(token), adminId, new Date(Date.now() + SESSION_DAYS * 86400000).toISOString());
    setSessionCookie(res, token);
    return res.json({ success: true, username, trial: getTrialStatus() });
  } catch {
    return res.status(500).json({ error: 'No se pudo crear el administrador inicial.' });
  }
});

router.post('/login', async (req, res) => {
  const key = clientKey(req);
  if (loginLocked(key)) return res.status(429).json({ error: 'Demasiados intentos. Espere 15 minutos antes de intentar de nuevo.' });
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const user = findUser(username);
  if (!user || !user.password_hash.startsWith('scrypt:')) { recordLoginFailure(key); return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' }); }
  const [, saltHex, hashHex] = user.password_hash.split(':');
  try {
    const computed = await scrypt(password, Buffer.from(saltHex, 'hex'), 64) as Buffer;
    const expected = Buffer.from(hashHex, 'hex');
    if (computed.length !== expected.length || !timingSafeEqual(computed, expected)) { recordLoginFailure(key); return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' }); }
    clearLoginFailures(key);
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').run(hashToken(token), user.id, new Date(Date.now() + SESSION_DAYS * 86400000).toISOString());
    setSessionCookie(res, token);
    res.json({ success: true, username: user.username });
  } catch {
    res.status(500).json({ error: 'Error validando credenciales.' });
  }
});

router.post('/logout', (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hashToken(token));
  clearSessionCookie(res);
  res.json({ success: true });
});
router.get('/session', (req, res) => {
  const user = sessionUser(req);
  res.json({ authenticated: Boolean(user), user: user ? { id: user.id, username: user.username } : null });
});
router.get('/license-status', (_req, res) => {
  res.json({ ...getTrialStatus(), adminConfigured: hasAdmin() });
});

// Authenticated local SQLite backup. It intentionally bypasses the trial gate
// so owners can recover their data even after the trial expires.
router.get('/database/integrity', (req, res) => {
  if (!sessionUser(req)) return res.status(401).json({ error: 'Sesión requerida.' });
  try {
    const rows = db.query('PRAGMA integrity_check').all() as Array<{ integrity_check: string }>;
    const ok = rows.length > 0 && rows.every((row) => row.integrity_check === 'ok');
    res.json({ ok, checkedAt: new Date().toISOString(), message: ok ? 'SQLite está íntegra.' : 'SQLite reportó inconsistencias.' });
  } catch {
    res.status(500).json({ ok: false, message: 'No se pudo verificar la integridad de SQLite.' });
  }
});

router.get('/backup/download', async (req, res) => {
  if (!sessionUser(req)) return res.status(401).json({ error: 'Sesión requerida.' });
  const backupPath = path.join(os.tmpdir(), `planilla177-backup-${randomBytes(12).toString('hex')}.sqlite3`);
  try {
    const integrity = db.query('PRAGMA integrity_check').all() as Array<{ integrity_check: string }>;
    if (!integrity.length || integrity.some((row) => row.integrity_check !== 'ok')) {
      return res.status(409).json({ error: 'La base de datos no superó la verificación de integridad. No se generó respaldo; consulte soporte antes de continuar.' });
    }
    await fs.writeFile(backupPath, db.serialize());
    res.download(backupPath, `planilla177-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite3`, async (error) => {
      try { await fs.unlink(backupPath); } catch { /* temporary file may already be gone */ }
      if (error && !res.headersSent) res.status(500).json({ error: 'No se pudo descargar la copia SQLite.' });
    });
  } catch {
    try { await fs.unlink(backupPath); } catch { /* cleanup best-effort */ }
    res.status(500).json({ error: 'No se pudo generar la copia SQLite.' });
  }
});
router.post('/telemetry/local-event', requireSession, (req, res) => {
  const allowed = new Set(['app_opened', 'trial_notice_shown', 'license_screen_opened', 'app_error', 'installation_setup_completed']);
  const name = String(req.body?.eventName || '');
  if (!allowed.has(name)) return res.status(400).json({ error: 'Evento no permitido.' });
  // Local telemetry must never capture business data, documents, inventory, or user-entered text.
  // Only fixed, non-sensitive product metadata is accepted for the setup event.
  const incoming = req.body?.payload && typeof req.body.payload === 'object' && !Array.isArray(req.body.payload) ? req.body.payload : {};
  const payload: Record<string, string> = {};
  if (name === 'installation_setup_completed') {
    if (incoming.product === 'Planilla177') payload.product = 'Planilla177';
    if (typeof incoming.version === 'string' && /^\d{1,3}(\.\d{1,3}){0,3}$/.test(incoming.version)) payload.version = incoming.version;
  }
  event(name, payload);
  res.status(202).json({ stored: true });
});


export async function requireSession(req: Request, res: Response, next: () => void) {
  if (!sessionUser(req)) return res.status(401).json({ error: 'Sesión requerida.' });
  const bridgePort = Number(process.env.PLANILLA_LICENSE_BRIDGE_PORT || 0);
  const bridgeToken = process.env.PLANILLA_LICENSE_BRIDGE_TOKEN || '';
  if (bridgePort && bridgeToken) {
    try {
      const response = await fetch('http://127.0.0.1:' + bridgePort + '/status', {
        headers: { Authorization: 'Bearer ' + bridgeToken },
        signal: AbortSignal.timeout(2500)
      });
      if (!response.ok) throw new Error('Licensing bridge unavailable.');
      const license = await response.json() as { blocked?: boolean };
      if (license.blocked === true) return res.status(402).json({ error: 'Prueba vencida o licencia no válida. Consulte los planes para continuar.' });
      return next();
    } catch {
      return res.status(503).json({ error: 'No se pudo comprobar la licencia de forma segura. Reinicie la aplicación o conecte el equipo para revalidar.' });
    }
  }
  const trial = getTrialStatus();
  if (trial.expired) return res.status(402).json({ error: 'Prueba vencida. Consulte los planes para continuar.' });
  next();
}
router.get('/documents', requireSession, (_req, res) => {
  const rows = db.prepare('SELECT id, payload, updated_at FROM planilla_documents ORDER BY updated_at DESC').all() as Array<{id:string;payload:string;updated_at:string}>;
  res.json(rows.map((row: { id: string; payload: string; updated_at: string }) => ({ id: row.id, document: JSON.parse(row.payload), updatedAt: row.updated_at })));
});
router.put('/documents/:id', requireSession, (req, res) => {
  const id = String(req.params.id || '').slice(0, 120);
  const payload = req.body?.document;
  if (!id || !payload || typeof payload !== 'object') return res.status(400).json({ error: 'Documento inválido.' });
  const updatedAt = new Date().toISOString();
  db.prepare('INSERT INTO planilla_documents (id,payload,updated_at) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').run(id, JSON.stringify(payload), updatedAt);
  res.json({ saved: true, id, updatedAt });
});
router.delete('/documents/:id', requireSession, (req, res) => {
  db.prepare('DELETE FROM planilla_documents WHERE id=?').run(String(req.params.id).slice(0, 120));
  res.json({ deleted: true });
});
router.get('/inventory', requireSession, (_req, res) => {
  const rows = db.prepare('SELECT id,payload,updated_at FROM inventory_products ORDER BY updated_at DESC').all() as Array<{id:string;payload:string;updated_at:string}>;
  res.json(rows.map((row: { id: string; payload: string; updated_at: string }) => ({ id: row.id, product: JSON.parse(row.payload), updatedAt: row.updated_at })));
});
router.put('/inventory/:id', requireSession, (req, res) => {
  const id = String(req.params.id || '').slice(0, 120);
  const payload = req.body?.product;
  if (!id || !payload || typeof payload !== 'object') return res.status(400).json({ error: 'Producto inválido.' });
  const updatedAt = new Date().toISOString();
  db.prepare('INSERT INTO inventory_products (id,payload,updated_at) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').run(id, JSON.stringify(payload), updatedAt);
  res.json({ saved: true, id, updatedAt });
});
router.delete('/inventory/:id', requireSession, (req, res) => {
  db.prepare('DELETE FROM inventory_products WHERE id=?').run(String(req.params.id).slice(0, 120));
  res.json({ deleted: true });
});


router.get('/app-data', requireSession, (_req, res) => {
  const stateRows = db.prepare("SELECT key,value FROM app_state WHERE key IN ('draft','history','inventory','company_settings','cost_basis','auto_calculate','export_options')").all() as Array<{key:string;value:string}>;
  const state = Object.fromEntries(stateRows.map((row: { key: string; value: string }) => [row.key, row.value]));
  const inventoryRows = db.prepare('SELECT id,payload,updated_at FROM inventory_products ORDER BY updated_at DESC').all() as Array<{id:string;payload:string;updated_at:string}>;
  const docsRows = db.prepare('SELECT id,payload,updated_at FROM planilla_documents ORDER BY updated_at DESC').all() as Array<{id:string;payload:string;updated_at:string}>;
  res.json({ state, inventory: inventoryRows.map((row: {id:string;payload:string;updated_at:string})=>JSON.parse(row.payload)), documents: docsRows.map((row: {id:string;payload:string;updated_at:string})=>JSON.parse(row.payload)) });
});
router.put('/app-data/:key', requireSession, (req, res) => {
  const permitted = new Set(['draft','history','inventory','company_settings','cost_basis','auto_calculate','export_options']);
  const key = String(req.params.key);
  if (!permitted.has(key)) return res.status(400).json({ error: 'Clave de estado no permitida.' });
  const value = JSON.stringify(req.body?.value ?? null);
  saveState(key, value);
  res.json({ saved: true });
});

export default router;
