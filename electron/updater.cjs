'use strict';
const { app, dialog, nativeImage, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const https = require('node:https');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const OWNER = 'tauro110710';
const REPO = 'Planilla';
const PRODUCT = 'Planilla Art.177';
const CHECK_INTERVAL = 3 * 60 * 1000;
const INITIAL_CHECK_DELAY = 12 * 1000;
const MAX_INSTALLER_BYTES = 300 * 1024 * 1024;
const MIN_INSTALLER_BYTES = 30 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 3 * 60 * 1000;
let promptOpen = false, checking = false, downloadedInstaller = null;
let consecutiveFailures = 0, failureNoticeShown = false;
function logUpdater(message, error) {
  const detail = error ? (error.stack || error.message || String(error)) : '';
  const line = '[' + new Date().toISOString() + '] ' + message + (detail ? ' | ' + detail : '') + '\n';
  try {
    const logPath = path.join(app.getPath('userData'), 'updater.log');
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(logPath, line, 'utf8');
  } catch {}
  console.warn('[updater]', message, detail);
}
function compareVersions(a, b) {
  const aa = String(a).split('.').map(Number), bb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) {
    const x = aa[i] || 0, y = bb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}
function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': PRODUCT, Accept: 'application/vnd.github+json' } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; if (data.length > 3_000_000) req.destroy(new Error('Respuesta demasiado grande')); });
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch (e) { reject(e); } });
    });
    req.setTimeout(15000, () => req.destroy(new Error('Timeout consultando la versión publicada')));
    req.on('error', reject);
  });
}
async function verifyInstaller(filePath, expectedDigest) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size < MIN_INSTALLER_BYTES || stat.size > MAX_INSTALLER_BYTES) return false;
  if (!expectedDigest || !/^sha256:[a-f0-9]{64}$/i.test(expectedDigest)) return true;
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk);
  return 'sha256:' + hash.digest('hex') === expectedDigest.toLowerCase();
}
async function downloadAsset(asset, target) {
  const response = await fetch(asset.browser_download_url, { redirect: 'follow', headers: { 'User-Agent': PRODUCT }, signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok || !response.body) throw new Error('Descarga del instalador fallida: HTTP ' + response.status);
  const length = Number(response.headers.get('content-length') || 0);
  if (length > MAX_INSTALLER_BYTES) throw new Error('El instalador excede el tamaño permitido.');
  const temporary = target + '.part';
  let received = 0, lastProgressLog = 0;
  const limiter = new Transform({ transform(chunk, encoding, callback) {
    received += chunk.length;
    if (received > MAX_INSTALLER_BYTES) return callback(new Error('El instalador excede el tamaño permitido.'));
    if (received - lastProgressLog >= 10 * 1024 * 1024) {
      lastProgressLog = received;
      const percent = asset.size ? Math.min(99, Math.round(received * 100 / asset.size)) + '%' : Math.round(received / (1024 * 1024)) + ' MB';
      logUpdater('Progreso de descarga ' + asset.name + ': ' + percent + ' (' + received + ' bytes).');
    }
    callback(null, chunk);
  }});
  try {
    fs.rmSync(temporary, { force: true });
    await pipeline(response.body, limiter, fs.createWriteStream(temporary, { flags: 'wx' }));
    if (received < MIN_INSTALLER_BYTES) throw new Error('El instalador descargado está incompleto (' + received + ' bytes).');
    if (asset.digest && asset.digest.startsWith('sha256:') && !(await verifyInstaller(temporary, asset.digest))) throw new Error('La verificación SHA-256 del instalador falló.');
    fs.rmSync(target, { force: true });
    fs.renameSync(temporary, target);
    logUpdater('Instalador descargado y verificado: ' + asset.name + ' (' + received + ' bytes).');
  } catch (error) { fs.rmSync(temporary, { force: true }); throw error; }
}
async function promptInstall(release) {
  if (promptOpen || !downloadedInstaller) return;
  promptOpen = true;
  const iconCandidate = [path.join(__dirname, '..', 'dist', 'planilla-icon.png'), path.join(__dirname, '..', 'public', 'planilla-icon.png'), path.join(__dirname, '..', 'build-resources', 'icon.png')].find(p => fs.existsSync(p));
  const dialogIcon = iconCandidate ? nativeImage.createFromPath(iconCandidate) : undefined;
  try {
    const choice = await dialog.showMessageBox({ ...(dialogIcon && !dialogIcon.isEmpty() ? { icon: dialogIcon } : {}),
      type: 'info', title: PRODUCT, message: 'La actualización ' + release.tag_name + ' está lista.',
      detail: 'El instalador se descargó en segundo plano y se verificó. Puedes instalarla ahora o dejarlo para más tarde. Tus datos locales SQLite se conservarán.',
      buttons: ['Instalar ahora', 'Recordar más tarde'], defaultId: 1, cancelId: 1, noLink: true });
    if (choice.response === 0) {
      const launchError = await shell.openPath(downloadedInstaller);
      if (launchError) { logUpdater('No se pudo abrir el instalador descargado.', new Error(launchError)); dialog.showErrorBox(PRODUCT, 'No se pudo abrir el instalador: ' + launchError); return; }
      app.quit();
    }
  } finally { promptOpen = false; }
}
async function checkForUpdate() {
  if (checking || promptOpen || !app.isPackaged) return;
  checking = true;
  try {
    logUpdater('Comprobando actualizaciones. Versión instalada: ' + app.getVersion());
    const release = await getJson('https://api.github.com/repos/' + OWNER + '/' + REPO + '/releases/latest');
    if (release.draft || release.prerelease || !release.tag_name) throw new Error('GitHub no devolvió una publicación estable válida.');
    const version = release.tag_name.replace(/^[vV]/, '');
    logUpdater('Versión estable publicada detectada: ' + version);
    if (compareVersions(version, app.getVersion()) <= 0) {
      consecutiveFailures = 0; failureNoticeShown = false; logUpdater('La instalación ya está actualizada.'); return;
    }
    const expectedName = 'Planilla-Art177-Setup-v' + version + '.exe';
    const asset = (release.assets || []).find(a => a.name === expectedName && a.browser_download_url);
    if (!asset) throw new Error('La publicación ' + release.tag_name + ' no contiene el instalador esperado: ' + expectedName);
    if (asset.size && (asset.size < MIN_INSTALLER_BYTES || asset.size > MAX_INSTALLER_BYTES)) throw new Error('Tamaño de instalador no válido: ' + asset.size + ' bytes.');
    const folder = path.join(os.tmpdir(), 'PlanillaArt177-updates');
    fs.mkdirSync(folder, { recursive: true });
    const destination = path.join(folder, expectedName);
    if (fs.existsSync(destination) && !(await verifyInstaller(destination, asset.digest))) {
      logUpdater('Instalador local no válido; se volverá a descargar.'); fs.rmSync(destination, { force: true });
    }
    if (!fs.existsSync(destination)) { logUpdater('Descargando v' + version + ' desde GitHub (' + (asset.size || 'tamaño no informado') + ' bytes).'); await downloadAsset(asset, destination); }
    else logUpdater('Instalador v' + version + ' ya existe y pasa la validación.');
    downloadedInstaller = destination; consecutiveFailures = 0; failureNoticeShown = false;
    await promptInstall(release);
  } catch (error) {
    consecutiveFailures++;
    logUpdater('Falló la comprobación/descarga automática (intento ' + consecutiveFailures + '). Se reintentará en 3 minutos.', error);
    if (!failureNoticeShown) {
      failureNoticeShown = true;
      dialog.showMessageBox({ type: 'warning', title: PRODUCT + ' — Actualizador',
        message: 'No se pudo comprobar o descargar la actualización automáticamente.',
        detail: 'El programa seguirá funcionando y volverá a intentarlo en unos minutos. Consulta updater.log en la carpeta de datos de Planilla Art.177 para ver el motivo.',
        buttons: ['Entendido'], noLink: true }).catch(noticeError => logUpdater('No se pudo mostrar el aviso de error del actualizador.', noticeError));
    }
  } finally { checking = false; }
}
function startUpdateChecks() {
  logUpdater('Actualizador automático iniciado; primera comprobación en 12 segundos y repetición cada 3 minutos.');
  setTimeout(() => void checkForUpdate(), INITIAL_CHECK_DELAY);
  setInterval(() => void checkForUpdate(), CHECK_INTERVAL);
}
module.exports = { startUpdateChecks };
