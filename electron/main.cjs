'use strict';

const { app, BrowserWindow, dialog, nativeImage, shell, ipcMain, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { startUpdateChecks } = require('./updater.cjs');
const { createLicensing } = require('./licensing.cjs');
const { createTelemetry } = require('./telemetry.cjs');

const PRODUCT_NAME = 'Planilla Art.177';
const devUrl = process.env.PLANILLA_DEV_URL || null;
const isSmokeMode = process.env.PLANILLA_RENDERER_SMOKE === '1';

let mainWindow = null;
let isQuitting = false;
let licensing = null;
let rendererFailed = false;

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
  try {
    const distFile = process.platform === 'win32' ? 'planilla-icon.ico' : 'planilla-icon.png';
    const buildFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
    const candidates = [
      path.join(__dirname, '..', 'dist', distFile),
      path.join(__dirname, '..', 'public', distFile),
      path.join(__dirname, '..', 'build-resources', buildFile),
    ];
    const matched = candidates.find((candidate) => fs.existsSync(candidate));
    if (!matched) return undefined;
    if (process.platform === 'win32') return matched;
    const img = nativeImage.createFromPath(matched);
    return img && !img.isEmpty() ? img : matched;
  } catch {
    return undefined;
  }
}

function showMainWindowSafely() {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible() && !isSmokeMode) {
    mainWindow.show();
  }
}

function buildFallbackErrorPage(errorCode, errorDescription) {
  const safeCode = String(errorCode || '');
  const safeDesc = String(errorDescription || 'No se pudo cargar la interfaz local.').replace(/[<>&"]/g, '');
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${PRODUCT_NAME}</title><style>body{margin:0;font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px}.card{max-width:440px;width:100%;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:24px;text-align:center}h1{font-size:18px;margin:0 0 8px;color:#12304a}p{font-size:13px;color:#475569;margin:0 0 16px}button{background:#12304a;color:#fff;border:0;border-radius:6px;padding:10px 18px;font-size:13px;font-weight:600;cursor:pointer}</style></head><body><div class="card"><h1>No se pudo cargar ${PRODUCT_NAME}</h1><p>${safeDesc} (${safeCode})</p><button onclick="location.reload()">Reintentar</button></div></body></html>`;
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
}

function createMainWindow() {
  const appIcon = resolveAppIcon();
  mainWindow = new BrowserWindow({
    title: PRODUCT_NAME,
    width: 1360,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    autoHideMenuBar: true,
    show: false,
    backgroundColor: '#f8fafc',
    ...(appIcon ? { icon: appIcon } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    console.error('[renderer-load-failed]', errorCode, errorDescription, validatedURL);
    if (isMainFrame) {
      rendererFailed = true;
      if (!isSmokeMode && mainWindow && !mainWindow.isDestroyed() && !String(validatedURL || '').startsWith('data:text/html')) {
        void mainWindow.loadURL(buildFallbackErrorPage(errorCode, errorDescription));
        showMainWindowSafely();
      }
    }
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    rendererFailed = true;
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
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'data:' && rendererFailed) return;
      const allowedFile = path.resolve(__dirname, '..', 'dist', 'index.html');
      const targetPath = path.normalize(decodeURIComponent(parsed.pathname).replace(/^\/([A-Za-z]:)/, '$1'));
      const isAllowedFile = parsed.protocol === 'file:' && targetPath === path.normalize(allowedFile);
      const isAllowedDevOrigin = Boolean(devUrl) && parsed.origin === new URL(devUrl).origin;
      if (!isAllowedFile && !isAllowedDevOrigin) event.preventDefault();
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.once('ready-to-show', showMainWindowSafely);
  mainWindow.webContents.once('did-finish-load', () => {
    if (!isSmokeMode) {
      setTimeout(showMainWindowSafely, 1200);
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });

  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    const indexPath = path.join(__dirname, '..', 'dist', 'index.html');
    mainWindow.loadFile(indexPath);
  }
}

app.whenReady().then(async () => {
  if (!app.requestSingleInstanceLock()) return;

  if (isSmokeMode) {
    const timeout = setTimeout(() => {
      console.error('[renderer-smoke] timed out waiting for renderer');
      app.exit(1);
    }, 20000);
    createMainWindow();
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        const deadline = Date.now() + 8000;
        let state = null;
        while (Date.now() < deadline) {
          if (rendererFailed) {
            console.error('[renderer-smoke] renderer failed to load');
            app.exit(1);
            return;
          }
          state = await mainWindow.webContents.executeJavaScript(`(function(){
            var root = document.getElementById("root");
            var hasChildren = Boolean(root && root.children.length > 0);
            var textLen = root ? (root.innerText || "").trim().length : 0;
            return { hasChildren: hasChildren, textLen: textLen };
          })()`);
          if (state && state.hasChildren && state.textLen > 0) {
            console.log('[renderer-smoke] renderer loaded and React mounted with visible content');
            clearTimeout(timeout);
            app.exit(0);
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        console.error('[renderer-smoke] React root remained empty or blank', state);
        app.exit(1);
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
    // Lifecycle telemetry is best-effort and must never block startup or core work.
    void createTelemetry({ app, productCode: 'PLANILLA_ART177' }).initialize().catch((error) => {
      console.warn('[telemetry] Lifecycle event delivery deferred:', error?.message || error);
    });
    registerDataIpc({ licensing, safeStorage, getMainWindow: () => mainWindow });
    const assertTrustedIpc = (event) => {
      if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) {
        throw new Error('Origen IPC no autorizado.');
      }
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
