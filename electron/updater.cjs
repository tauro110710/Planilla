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
// Poll frequently so already-running installations learn about new releases without restart.\nconst CHECK_INTERVAL = 3 * 60 * 1000;
const MAX_INSTALLER_BYTES = 300 * 1024 * 1024;
const MIN_INSTALLER_BYTES = 30 * 1024 * 1024;
let promptOpen = false;
let checking = false;
let downloadedInstaller = null;

function compareVersions(a, b) {
  const aa = String(a).split('.').map(Number);
  const bb = String(b).split('.').map(Number);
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
    req.setTimeout(15000, () => req.destroy(new Error('Timeout')));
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
  const response = await fetch(asset.browser_download_url, { redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error('No se pudo descargar el instalador.');
  const length = Number(response.headers.get('content-length') || 0);
  if (length > MAX_INSTALLER_BYTES) throw new Error('El instalador excede el tamaño permitido.');
  const temporary = target + '.part';
  let received = 0;
  const limiter = new Transform({
    transform(chunk, encoding, callback) {
      received += chunk.length;
      if (received > MAX_INSTALLER_BYTES) return callback(new Error('El instalador excede el tamaño permitido.'));
      callback(null, chunk);
    }
  });
  try {
    fs.rmSync(temporary, { force: true });
    await pipeline(response.body, limiter, fs.createWriteStream(temporary, { flags: 'wx' }));
    if (received < MIN_INSTALLER_BYTES) throw new Error('El instalador descargado está incompleto.');
    if (asset.digest && asset.digest.startsWith('sha256:') && !(await verifyInstaller(temporary, asset.digest))) {
      throw new Error('La verificación SHA-256 del instalador falló.');
    }
    fs.rmSync(target, { force: true });
    fs.renameSync(temporary, target);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}
async function promptInstall(release) {
  if (promptOpen || !downloadedInstaller) return;
  promptOpen = true;
  const iconCandidate = [
    path.join(__dirname, '..', 'dist', 'planilla-icon.png'),
    path.join(__dirname, '..', 'public', 'planilla-icon.png'),
    path.join(__dirname, '..', 'build-resources', 'icon.png'),
  ].find((p) => fs.existsSync(p));
  const dialogIcon = iconCandidate ? nativeImage.createFromPath(iconCandidate) : undefined;
  const choice = await dialog.showMessageBox({
    ...(dialogIcon && !dialogIcon.isEmpty() ? { icon: dialogIcon } : {}),
    type: 'info', title: PRODUCT, message: 'La actualización ' + release.tag_name + ' está lista.',
    detail: 'El instalador se descargó en segundo plano. Puedes instalarla ahora o dejarlo para más tarde. Tus datos locales SQLite se conservarán.',
    buttons: ['Instalar ahora', 'Recordar más tarde'], defaultId: 1, cancelId: 1, noLink: true
  });
  promptOpen = false;
  if (choice.response === 0) {
    const installer = downloadedInstaller;
    const launchError = await shell.openPath(installer);
    if (launchError) {
      dialog.showErrorBox(PRODUCT, 'No se pudo abrir el instalador: ' + launchError);
        return;
    }
    app.quit();
  }
}
async function checkForUpdate() {
  if (checking || promptOpen || !app.isPackaged) return;
  checking = true;
  try {
    const release = await getJson('https://api.github.com/repos/' + OWNER + '/' + REPO + '/releases/latest');
    if (release.draft || release.prerelease || !release.tag_name) return;
    const version = release.tag_name.replace(/^[vV]/, '');
    if (compareVersions(version, app.getVersion()) <= 0) return;
    const asset = (release.assets || []).find(a => /^Planilla-Art177-Setup-v.*\.exe$/i.test(a.name));
    if (!asset || !asset.browser_download_url) return;
    const folder = path.join(os.tmpdir(), 'PlanillaArt177-updates');
    fs.mkdirSync(folder, { recursive: true });
    const destination = path.join(folder, 'Planilla-Art177-Update-v' + version + '.exe');
    if (fs.existsSync(destination) && !(await verifyInstaller(destination, asset.digest))) fs.rmSync(destination, { force: true });
    if (!fs.existsSync(destination)) await downloadAsset(asset, destination);
    downloadedInstaller = destination;
    await promptInstall(release);
  } catch {
    // Update checks are best-effort; never interrupt offline work.
  } finally {
    checking = false;
  }
}
function startUpdateChecks() {
  setTimeout(() => void checkForUpdate(), 12000);
  setInterval(() => void checkForUpdate(), CHECK_INTERVAL);
}
module.exports = { startUpdateChecks };
