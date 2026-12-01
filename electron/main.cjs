'use strict';

const { app, BrowserWindow, dialog, shell, ipcMain, safeStorage } = require('electron');
const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { startUpdateChecks } = require('./updater.cjs');
const { createLicensing } = require('./licensing.cjs');

const PRODUCT_NAME = 'Planilla Art.177';
const APP_ROOT = app.isPackaged ? path.join(process.resourcesPath, 'app.asar.unpacked') : path.resolve(__dirname, '..');
const LEGACY_DATA_DIR = path.join(os.homedir(), '.planilla177');

let backend = null;
let mainWindow = null;
let serverPort = null;
let backendErrorOutput = '';
let backendSpawnError = null;
let backendReady = false;
let isQuitting = false;
let licensing = null;
let licenseBridgeServer = null;
let licenseBridgePort = null;
const licenseBridgeSecret = crypto.randomBytes(32).toString('hex');

app.setName(PRODUCT_NAME);
app.setAppUserModelId('com.sicoven.planillaart177');
const dataDirectory = path.join(app.getPath('appData'), PRODUCT_NAME);
app.setPath('userData', dataDirectory);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function startLicenseBridge() {
  return new Promise((resolve, reject) => {
    licenseBridgeServer = http.createServer(async (req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.headers.authorization !== 'Bearer ' + licenseBridgeSecret) {
        res.writeHead(401); return res.end(JSON.stringify({ error: 'Unauthorized' }));
      }
      try {
        if (req.method === 'GET' && req.url === '/status') {
          if (!licensing) { res.writeHead(503); return res.end(JSON.stringify({ error: 'Licensing not ready' })); }
          return res.end(JSON.stringify(licensing.status()));
        }
        if (req.method === 'GET' && req.url === '/plans') {
          if (!licensing) { res.writeHead(503); return res.end(JSON.stringify({ error: 'Licensing not ready' })); }
          await licensing.openPlans(); return res.end(JSON.stringify({ ok: true }));
        }
        if (req.method === 'POST' && (req.url === '/activate' || req.url === '/refresh')) {
          let raw = '';
          for await (const chunk of req) { raw += chunk; if (raw.length > 4096) throw new Error('Request too large'); }
          const body = raw ? JSON.parse(raw) : {};
          if (!licensing) { res.writeHead(503); return res.end(JSON.stringify({ error: 'Licensing not ready' })); }
          const result = req.url === '/activate' ? await licensing.activate(body.licenseKey) : await licensing.refresh(true);
          return res.end(JSON.stringify(result));
        }
        res.writeHead(404); return res.end(JSON.stringify({ error: 'Not found' }));
      } catch (error) {
        res.writeHead(400); return res.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Licensing request failed' }));
      }
    });
    licenseBridgeServer.once('error', reject);
    licenseBridgeServer.listen(0, '127.0.0.1', () => {
      const address = licenseBridgeServer.address();
      licenseBridgePort = address && typeof address === 'object' ? address.port : null;
      if (!licenseBridgePort) return reject(new Error('No se pudo iniciar el puente interno de licencias.'));
      resolve(licenseBridgePort);
    });
  });
}

function prepareDataDirectory() {
  fs.mkdirSync(dataDirectory, { recursive: true });
  const destinationDb = path.join(dataDirectory, 'planilla177.sqlite3');
  const legacyDb = path.join(LEGACY_DATA_DIR, 'planilla177.sqlite3');

  // Migrate the prior local database once, preserving SQLite WAL files too.
  if (!fs.existsSync(destinationDb) && fs.existsSync(legacyDb)) {
    for (const suffix of ['', '-wal', '-shm']) {
      const source = legacyDb + suffix;
      if (fs.existsSync(source)) fs.copyFileSync(source, destinationDb + suffix);
    }
  }
}

function getAvailablePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = address && typeof address === 'object' ? address.port : null;
      probe.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

function probeServer(port) {
  return new Promise((resolve) => {
    const request = http.get({
      hostname: '127.0.0.1',
      port,
      path: '/api/licensing/license-status',
      timeout: 1200,
    }, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.on('timeout', () => {
      request.destroy();
      resolve(false);
    });
    request.on('error', () => resolve(false));
  });
}

async function startBackend() {
  prepareDataDirectory();
  serverPort = await getAvailablePort();

  const serverEntry = path.join(APP_ROOT, 'server.ts');
  const tsxCli = path.join(APP_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  if (!fs.existsSync(tsxCli)) {
    throw new Error('No se encontró el runtime Node.js/tsx incluido para el servidor local.');
  }
  if (!fs.existsSync(serverEntry)) {
    throw new Error('No se encontró el servidor local de Planilla Art.177.');
  }

  backend = spawn(process.execPath, ['--experimental-sqlite', tsxCli, serverEntry], {
    cwd: APP_ROOT,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(serverPort),
      PLANILLA_DATA_DIR: dataDirectory,
      PLANILLA_LICENSE_BRIDGE_PORT: String(licenseBridgePort),
      PLANILLA_LICENSE_BRIDGE_TOKEN: licenseBridgeSecret,
      ELECTRON_RUN_AS_NODE: '1',
    },
  });

  backend.stderr.on('data', (chunk) => {
    backendErrorOutput = (backendErrorOutput + chunk.toString()).slice(-5000);
  });
  backend.on('error', (error) => { backendSpawnError = error; });
  backend.on('exit', (code) => {
    if (backendReady && !isQuitting) {
      dialog.showErrorBox(PRODUCT_NAME, 'El servidor local se detuvo inesperadamente (código ' + code + '). Reinicie la aplicación.');
      app.quit();
    }
  });

  const startedAt = Date.now();
  while (Date.now() - startedAt < 45000) {
    if (backendSpawnError) throw backendSpawnError;
    if (backend.exitCode !== null) {
      throw new Error('El servidor local se cerró durante el inicio. ' + backendErrorOutput);
    }
    if (await probeServer(serverPort)) {
      backendReady = true;
      return serverPort;
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error('El servidor local no respondió en 45 segundos. ' + backendErrorOutput);
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    title: PRODUCT_NAME,
    width: 1360,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    autoHideMenuBar: true,
    show: false,
    backgroundColor: '#f8fafc',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const localOrigin = `http://127.0.0.1:${serverPort}/`;
    if (!url.startsWith(localOrigin)) event.preventDefault();
  });

  mainWindow.once('ready-to-show', () => mainWindow && mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadURL(`http://127.0.0.1:${serverPort}`);
}

app.whenReady().then(async () => {
  if (!app.requestSingleInstanceLock()) return;
  try {
    await startLicenseBridge();
    await startBackend();
    let legacyTrialStartedAt = null;
    try {
      const response = await fetch('http://127.0.0.1:' + serverPort + '/api/licensing/license-status', { signal: AbortSignal.timeout(2500) });
      if (response.ok) { const trial = await response.json(); legacyTrialStartedAt = trial.startedAt || null; }
    } catch { /* license client falls back to current local trial if metadata is unavailable */ }
    licensing = createLicensing({ app, safeStorage, shell, initialTrialStartedAt: legacyTrialStartedAt });
    await licensing.initialize();
    ipcMain.handle('license:status', () => licensing.status());
    ipcMain.handle('license:refresh', () => licensing.refresh(true));
    ipcMain.handle('license:activate', (_event, key) => licensing.activate(key));
    ipcMain.handle('license:open-plans', () => licensing.openPlans());
    createMainWindow();
    startUpdateChecks();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    dialog.showErrorBox(PRODUCT_NAME, message);
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  if (backend && backend.exitCode === null) backend.kill();
  if (licenseBridgeServer) licenseBridgeServer.close();
});

app.on('window-all-closed', () => app.quit());

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && serverPort) createMainWindow();
});

