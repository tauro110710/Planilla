import React, { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldCheck, KeyRound, ExternalLink } from 'lucide-react';

type LicenseStatus = {
  state?: string;
  blocked?: boolean;
  message?: string;
  trialExpiresAt?: string;
  remainingMs?: number;
  offlineUntil?: string;
  offlineRemainingMs?: number;
  lastVerifiedAt?: string;
  connectionError?: string;
};

const statusLabels: Record<string, string> = {
  trial: 'Prueba gratuita activa',
  trial_expired: 'Prueba vencida',
  licensed: 'Licencia activa',
  licensed_offline: 'Licencia activa · modo offline',
  revoked: 'Licencia revocada',
  license_expired: 'Token offline vencido',
  clock_error: 'Revisión de fecha y hora requerida',
};

function daysFrom(ms?: number) {
  return typeof ms === 'number' && ms > 0 ? Math.ceil(ms / 86400000) : 0;
}

export function LicensePanel() {
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [activated, setActivated] = useState(false);

  const refresh = async () => {
    if (!window.planillaDesktop) return;
    const next = await window.planillaDesktop.licenseRefresh();
    setStatus(next as LicenseStatus);
  };

  useEffect(() => {
    if (!window.planillaDesktop) return;
    window.planillaDesktop.licenseStatus().then(next => setStatus(next as LicenseStatus)).catch(e => setError(e instanceof Error ? e.message : 'No se pudo consultar el licenciamiento.'));
  }, []);

  const activate = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      if (!window.planillaDesktop) throw new Error('Esta función está disponible en la aplicación de escritorio.');
      const next = await window.planillaDesktop.licenseActivate(key);
      setStatus(next as LicenseStatus);
      setKey('');
      setActivated(true);
      setNotice('Licencia validada correctamente en CRM-SICOVEN.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo activar la licencia.');
    } finally { setBusy(false); }
  };

  const current = status?.state || 'loading';
  return (
    <section className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5 space-y-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center shrink-0"><ShieldCheck className="w-5 h-5 text-slate-800"/></div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-slate-900">Licencia de Planilla Art.177</h2>
          <p className="text-xs text-slate-600 mt-1">{statusLabels[current] || (current === 'loading' ? 'Verificando estado…' : current)}</p>
          {current === 'trial' && <p className="text-xs text-slate-600 mt-1">Quedan {daysFrom(status?.remainingMs)} día(s). Vence {status?.trialExpiresAt ? new Date(status.trialExpiresAt).toLocaleDateString('es-VE') : '—'}.</p>}
          {(current === 'licensed' || current === 'licensed_offline') && <p className="text-xs text-slate-600 mt-1">Autorización offline hasta {status?.offlineUntil ? new Date(status.offlineUntil).toLocaleDateString('es-VE') : '—'}.</p>}
          {status?.message && <p className="text-xs text-slate-600 mt-2">{status.message}</p>}
        </div>
        <button type="button" onClick={() => void refresh().catch(e => setError(e instanceof Error ? e.message : 'Error actualizando.'))} disabled={busy} title="Revalidar licencia" className="inline-flex items-center justify-center p-2 border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50"><RefreshCw className="w-4 h-4"/></button>
      </div>
      <div className="grid sm:grid-cols-[1fr_auto] gap-2">
        <input value={key} onChange={e => setKey(e.target.value.toUpperCase())} maxLength={120} placeholder="Introduce tu clave de licencia" aria-label="Clave de licencia" className="w-full min-w-0 px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"/>
        <button type="button" onClick={() => void activate()} disabled={busy || !key.trim()} className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-slate-900 text-white text-sm font-semibold rounded-md disabled:opacity-50"><KeyRound className="w-4 h-4"/>{busy ? 'Validando…' : 'Activar licencia'}</button>
      </div>
      <button type="button" onClick={() => window.planillaDesktop?.licenseOpenPlans()} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 underline"><ExternalLink className="w-3.5 h-3.5"/>Ver planes y comprar</button>
      {notice && <p role="status" className="text-xs text-emerald-700 flex items-center gap-1"><CheckCircle2 className="w-4 h-4"/>{notice}</p>}
      {activated && <button type="button" onClick={() => window.location.reload()} className="w-full px-4 py-2 bg-emerald-700 text-white text-sm font-semibold rounded-md">Continuar con Planilla</button>}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      {status?.connectionError && <p className="text-xs text-amber-700">{status.connectionError}</p>}
    </section>
  );
}
