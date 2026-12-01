'use strict';

const { app, BrowserWindow, dialog, shell, ipcMain, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { startUpdateChecks } = require('./updater.cjs');
const { createLicensing } = require('./licensing.cjs');

const PRODUCT_NAME = 'Planilla Art.177';
const devUrl = process.env.PLANILLA_DEV_URL || null;
let mainWindow = null;
let isQuitting = false;
let licensing = null;

app.setName(PRODUCT_NAME);
app.setAppUserModelId('com.sicoven.planillaart177');
const dataDirectory = path.join(app.getPath('appData'), PRODUCT_NAME);
app.setPath('userData', dataDirectory);
process.env.PLANILLA_DATA_DIR = dataDirectory;
const { registerDataIpc, trialStart, shutdownDataService } = require('./data-service.cjs');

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

function resolveAppIcon() {
  const distFile = process.platform === 'win32' ? 'planilla-icon.ico' : 'planilla-icon.png';
  const buildFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const candidates = [
    path.join(__dirname, '..', 'dist', distFile),
    path.join(__dirname, '..', 'public', distFile),
    path.join(__dirname, '..', 'build-resources', buildFile),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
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
    icon: resolveAppIcon(),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error('[renderer-load-failed]', errorCode, errorDescription, validatedURL);
  });
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[renderer-process-gone]', details.reason, details.exitCode);
  });
  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) console.error('[renderer-console-error]', message, sourceId, line);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowedFile = path.resolve(__dirname, '..', 'dist', 'index.html');
    let targetPath = '';
    try { targetPath = path.normalize(decodeURIComponent(new URL(url).pathname).replace(/^\/([A-Za-z]:)/, '$1')); } catch {}
    const isAllowedFile = new URL(url).protocol === 'file:' && targetPath === path.normalize(allowedFile);
    let isAllowedDevOrigin = false;
    try { isAllowedDevOrigin = Boolean(devUrl) && new URL(url).origin === new URL(devUrl).origin; } catch {}
    if (!isAllowedFile && !isAllowedDevOrigin) event.preventDefault();
  });

  mainWindow.once('ready-to-show', () => { if (mainWindow && process.env.PLANILLA_RENDERER_SMOKE !== '1') mainWindow.show(); });
  mainWindow.on('closed', () => { mainWindow = null; });
  if (devUrl) mainWindow.loadURL(devUrl);
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

app.whenReady().then(async () => {
  if (!app.requestSingleInstanceLock()) return;
  if (process.env.PLANILLA_RENDERER_SMOKE === '1') {
    const timeout = setTimeout(() => {
      console.error('[renderer-smoke] timed out waiting for renderer');
      app.exit(1);
    }, 20000);
    createMainWindow();
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        const mounted = await mainWindow.webContents.executeJavaScript(
          'Boolean(document.getElementById("root") && document.getElementById("root").children.length > 0)'
        );
        if (!mounted) {
          console.error('[renderer-smoke] React root is empty');
          app.exit(1);
          return;
        }
        console.log('[renderer-smoke] renderer loaded and React mounted');
        clearTimeout(timeout);
        app.exit(0);
      } catch (error) {
        console.error('[renderer-smoke] check failed', error);
        app.exit(1);
      }
    });
    return;
  }
  try {
    licensing = createLicensing({ app, safeStorage, shell, initialTrialStartedAt: trialStart() });
    await licensing.initialize();
    registerDataIpc({ licensing, safeStorage, getMainWindow: () => mainWindow });
    const assertTrustedIpc = (event) => {
      if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) throw new Error('Origen IPC no autorizado.');
    };
    ipcMain.handle('license:status', (event) => { assertTrustedIpc(event); return licensing.status(); });
    ipcMain.handle('license:refresh', (event) => { assertTrustedIpc(event); return licensing.refresh(true); });
    ipcMain.handle('license:activate', (event, key) => { assertTrustedIpc(event); return licensing.activate(key); });
    ipcMain.handle('license:open-plans', (event) => { assertTrustedIpc(event); return licensing.openPlans(); });
    createMainWindow();
    if (!devUrl) startUpdateChecks();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    dialog.showErrorBox(PRODUCT_NAME, message);
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  shutdownDataService();
});

app.on('window-all-closed', () => app.quit());

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
});

