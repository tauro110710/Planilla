'use strict';
const { spawn } = require('node:child_process');
const electron = require('electron');
let viteServer;
let electronProcess;
let shuttingDown = false;

async function run() {
  const { createServer } = await import('vite');
  viteServer = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false } });
  await viteServer.listen();
  const devUrl = viteServer.resolvedUrls?.local?.[0];
  if (!devUrl) throw new Error('No se pudo obtener la URL local de Vite.');
  electronProcess = spawn(electron, ['.'], { stdio: 'inherit', env: { ...process.env, PLANILLA_DEV_URL: devUrl } });
  electronProcess.once('exit', (code, signal) => {
    if (!shuttingDown) {
      shuttingDown = true;
      void viteServer.close();
      process.exitCode = code ?? (signal ? 1 : 0);
    }
  });
}
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (electronProcess && !electronProcess.killed) electronProcess.kill();
  if (viteServer) await viteServer.close();
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
run().catch(async error => { console.error(error); await shutdown(); process.exitCode = 1; });
