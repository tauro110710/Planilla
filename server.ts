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
app.get('/api/licensing/license-status', (_req, res) => res.json({ ...getTrialStatus(), adminConfigured: hasAdmin() }));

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
