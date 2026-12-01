'use strict';
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const electronPath = path.join(process.cwd(), 'node_modules', 'electron', 'dist', 'electron.exe');
const result = spawnSync(electronPath, ['.'], {
  cwd: process.cwd(),
  env: { ...process.env, PLANILLA_RENDERER_SMOKE: '1' },
  encoding: 'utf8',
  timeout: 30000,
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) {
  console.error('[renderer-smoke] Electron launch error:', result.error.message);
  process.exit(1);
}
if (result.signal || result.status !== 0) {
  console.error('[renderer-smoke] Electron exited unexpectedly:', result.signal || result.status);
  process.exit(1);
}
console.log('[renderer-smoke] PASS');
