'use strict';

const { app, BrowserWindow, dialog, shell, ipcMain, safeStorage } = require('electron');
const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startUpdateChecks } = require('./updater.cjs');
const { createLicensing } = require('./licensing.cjs');

const PRODUCT_NAME = 'Planilla Art.177';
const APP_ROOT = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
const LEGACY_DATA_DIR = path.join(os.homedir(), '.planilla177');

let backend = null;
let mainWindow = null;
let serverPort = null;
let backendErrorOutput = '';
let backendSpawnError = null;
let backendReady = false;
let isQuitting = false;
let licensing = null;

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

  const bunExecutable = path.join(APP_ROOT, 'runtime', 'bun.exe');
  const serverEntry = path.join(APP_ROOT, 'server.ts');
  if (!fs.existsSync(bunExecutable)) {
    throw new Error('No se encontró el motor local incluido (runtime/bun.exe).');
  }
  if (!fs.existsSync(serverEntry)) {
    throw new Error('No se encontró el servidor local de Planilla Art.177.');
  }

  backend = spawn(bunExecutable, ['run', serverEntry], {
    cwd: APP_ROOT,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(serverPort),
      PLANILLA_DATA_DIR: dataDirectory,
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
    licensing = createLicensing({ app, safeStorage, shell });
    await licensing.initialize();
    ipcMain.handle('license:status', () => licensing.status());
    ipcMain.handle('license:refresh', () => licensing.refresh(true));
    ipcMain.handle('license:activate', (_event, key) => licensing.activate(key));
    ipcMain.handle('license:open-plans', () => licensing.openPlans());
    await startBackend();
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
});

app.on('window-all-closed', () => app.quit());

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && serverPort) createMainWindow();
});

