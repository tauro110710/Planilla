'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ENDPOINT = 'https://crm-sicoven.vercel.app/api/analytics/events';
const PRODUCT_CODE = 'PLANILLA_ART177';

function createTelemetry({ app, fetchImpl = global.fetch, appVersion } = {}) {
  let installationId;
  let queue = Promise.resolve();
  const idPath = path.join(app.getPath('userData'), 'telemetry-installation-id');
  function getId() {
    if (installationId) return installationId;
    try {
      const existing = fs.readFileSync(idPath, 'utf8').trim();
      if (/^[a-f0-9-]{32,128}$/i.test(existing)) installationId = existing;
    } catch {}
    if (!installationId) {
      installationId = crypto.randomUUID();
      fs.mkdirSync(path.dirname(idPath), { recursive: true });
      fs.writeFileSync(idPath, installationId, { mode: 0o600, flag: 'wx' });
    }
    return installationId;
  }
  function send(eventType) {
    const payload = { product_code: PRODUCT_CODE, event_type: eventType, installation_id: getId(),
      app_version: appVersion || app.getVersion(), platform: process.platform };
    queue = queue.then(() => fetchImpl(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(5000) })).catch(() => null);
    return queue;
  }
  async function initialize() {
    const installPath = path.join(app.getPath('userData'), 'telemetry-install-event');
    const firstPath = path.join(app.getPath('userData'), 'telemetry-first-launch');
    let first = false;
    try { fs.accessSync(firstPath); } catch { first = true; }
    let installEventPending = false;
    try { fs.accessSync(installPath); } catch { installEventPending = true; }
    if (installEventPending) {
      await send('install');
      try { fs.writeFileSync(installPath, new Date().toISOString(), { mode: '0o600', flag: 'wx' }); } catch {}
    }
    if (first) {
      try { fs.writeFileSync(firstPath, new Date().toISOString(), { mode: 0o600, flag: 'wx' }); } catch {}
      await send('first_launch');
    }
    await send('app_launch');
  }
  return { initialize, send };
}
module.exports = { createTelemetry };
