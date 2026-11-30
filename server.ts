import express from 'express';
import cookieParser from 'cookie-parser';
import authRoutes from './src/server/auth-routes.js';
import { getTrialStatus, hasAdmin } from './src/server/local-db.js';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '25mb' }));
app.use(cookieParser());
app.use('/api/auth', authRoutes);
const bridgePort = Number(process.env.PLANILLA_LICENSE_BRIDGE_PORT || 0);
const bridgeToken = process.env.PLANILLA_LICENSE_BRIDGE_TOKEN || '';
async function requestLicenseBridge(path: string, method = 'GET', body?: unknown) {
  if (!bridgePort || !bridgeToken) throw new Error('Licensing bridge not configured.');
  const response = await fetch('http://127.0.0.1:' + bridgePort + path, {
    method,
    headers: { Authorization: 'Bearer ' + bridgeToken, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(4000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Licensing service unavailable.');
  return payload;
}
app.get('/api/licensing/license-status', async (_req, res) => {
  if (!bridgePort || !bridgeToken) return res.json({ ...getTrialStatus(), adminConfigured: hasAdmin() });
  try { return res.json(await requestLicenseBridge('/status')); }
  catch (error) { return res.status(503).json({ error: error instanceof Error ? error.message : 'Licensing service unavailable.' }); }
});
app.post('/api/licensing/activate', async (req, res) => {
  try { return res.json(await requestLicenseBridge('/activate', 'POST', { licenseKey: req.body?.licenseKey })); }
  catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : 'Activation failed.' }); }
});
app.post('/api/licensing/refresh', async (_req, res) => {
  try { return res.json(await requestLicenseBridge('/refresh', 'POST', {})); }
  catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : 'Refresh failed.' }); }
});
app.get('/api/licensing/plans', async (_req, res) => {
  try { return res.json(await requestLicenseBridge('/plans')); }
  catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : 'Could not open plans.' }); }
});


async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const path = await import('node:path');
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '127.0.0.1', () => {
    console.log(`Planilla Art.177 local server listening on http://127.0.0.1:${PORT}`);
  });
}

startServer();
