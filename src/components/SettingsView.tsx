import React, { useEffect, useState } from 'react';
import { Building2, Check, Copy, LogOut, Download, Database, ShieldCheck } from 'lucide-react';
import { CompanySettings } from '../types/planilla';

interface SettingsViewProps {
  settings: CompanySettings;
  currentPlanillaEmpresa: string;
  currentPlanillaRif: string;
  sessionUser: string;
  onSaveSettings: (next: CompanySettings) => void;
  onLogout: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  currentPlanillaEmpresa,
  currentPlanillaRif,
  sessionUser,
  onSaveSettings,
  onLogout,
}) => {
  const [empresa, setEmpresa] = useState(settings.empresa);
  const [rif, setRif] = useState(settings.rif);
  const [savedBanner, setSavedBanner] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [integrityBusy, setIntegrityBusy] = useState(false);
  const [integrityResult, setIntegrityResult] = useState<{ok: boolean; message: string; checkedAt?: string} | null>(null);

  useEffect(() => {
    setEmpresa(settings.empresa);
    setRif(settings.rif);
  }, [settings]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings({
      empresa: empresa.trim(),
      rif: rif.trim().toUpperCase(),
    });
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 3000);
  };

  const handleCopyFromCurrentPlanilla = () => {
    if (currentPlanillaEmpresa.trim()) setEmpresa(currentPlanillaEmpresa.trim());
    if (currentPlanillaRif.trim()) setRif(currentPlanillaRif.trim().toUpperCase());
  };

  const hasCurrentHeader =
    Boolean(currentPlanillaEmpresa.trim()) || Boolean(currentPlanillaRif.trim());

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <section className="lg:col-span-7 min-w-0 w-full bg-white border border-slate-200 p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-xl font-bold text-slate-950">
              Configuración de Empresa
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              Guarde el nombre y RIF de su empresa para que se apliquen automáticamente a la
              planilla actual y a cada nueva planilla sin tener que escribirlos a diario.
            </p>
          </div>

          {hasCurrentHeader && (
            <button
              type="button"
              onClick={handleCopyFromCurrentPlanilla}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Tomar de la planilla actual</span>
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-7 min-w-0">
              <label
                htmlFor="cfg-empresa"
                className="block text-xs font-semibold text-slate-800 mb-1.5"
              >
                Nombre o Razón Social de la Empresa
              </label>
              <input
                id="cfg-empresa"
                type="text"
                value={empresa}
                onChange={(e) => setEmpresa(e.target.value)}
                placeholder="Ej. Multiservicios CCAR Group, C.A"
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-md text-slate-950 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-slate-900"
              />
            </div>

            <div className="sm:col-span-5 min-w-0">
              <label
                htmlFor="cfg-rif"
                className="block text-xs font-semibold text-slate-800 mb-1.5"
              >
                RIF Fiscal
              </label>
              <input
                id="cfg-rif"
                type="text"
                value={rif}
                onChange={(e) => setRif(e.target.value.toUpperCase())}
                placeholder="Ej. J-50839683-9"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-md text-slate-950 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-slate-900"
              />
            </div>
          </div>

          {savedBanner && (
            <div
              role="status"
              className="px-3 py-2 border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium flex items-center gap-2"
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>
                Datos guardados y aplicados automáticamente a la planilla oficial.
              </span>
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors"
            >
              <Check className="w-4 h-4" />
              <span>Guardar y Aplicar a Planillas</span>
            </button>
          </div>
        </form>
      </section>

      <aside className="lg:col-span-5 min-w-0 w-full space-y-4">
        {/* Live Official Header Preview */}
        <div className="bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
            <Building2 className="w-4 h-4 text-slate-600 shrink-0" />
            <h2 className="text-xs font-bold text-slate-900">
              Vista previa en el encabezado oficial SENIAT
            </h2>
          </div>

          <div className="border border-slate-900 p-3.5 bg-white text-slate-950 space-y-1.5">
            <p className="text-[11px] font-bold">
              EMPRESA:{' '}
              <span className="font-medium border-b border-slate-900 pb-0.5">
                {empresa.trim() || '____________________________________'}
              </span>
            </p>
            <p className="text-[11px] font-bold">
              RIF:{' '}
              <span className="font-mono font-medium border-b border-slate-900 pb-0.5">
                {rif.trim() || '________________________'}
              </span>
            </p>
            <p className="text-[10px] text-slate-500 pt-1">
              CONTROL DE ENTRADAS Y SALIDAS DE INVENTARIOS · 177 REGLAMENTO DE LA LEY DE ISLR
            </p>
          </div>
        </div>

        {/* SQLite integrity verification */}
        <div className="bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
            <ShieldCheck className="w-4 h-4 text-slate-600 shrink-0" />
            <h2 className="text-xs font-bold text-slate-900">Integridad de la base de datos</h2>
          </div>
          <p className="text-xs text-slate-600">Ejecute una comprobación de SQLite para detectar inconsistencias en el archivo local antes de realizar respaldos.</p>
          {integrityResult && <p role="status" className={`text-xs font-medium ${integrityResult.ok ? 'text-emerald-700' : 'text-red-700'}`}>{integrityResult.message}{integrityResult.checkedAt ? ` · ${new Date(integrityResult.checkedAt).toLocaleString('es-VE')}` : ''}</p>}
          <button type="button" disabled={integrityBusy} onClick={async () => {
            setIntegrityBusy(true);
            setIntegrityResult(null);
            try {
              const response = await fetch('/api/auth/database/integrity');
              const result = await response.json();
              if (!response.ok) throw new Error(result.message || 'No se pudo verificar SQLite.');
              setIntegrityResult(result);
            } catch (error) {
              setIntegrityResult({ ok: false, message: error instanceof Error ? error.message : 'Error de integridad.' });
            } finally {
              setIntegrityBusy(false);
            }
          }} className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{integrityBusy ? 'Verificando…' : 'Verificar integridad SQLite'}</span>
          </button>
        </div>

        {/* Local database backup */}
        <div className="bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
            <Database className="w-4 h-4 text-slate-600 shrink-0" />
            <h2 className="text-xs font-bold text-slate-900">Respaldo de datos locales</h2>
          </div>
          <p className="text-xs text-slate-600">Descargue una copia de la base SQLite completa. El respaldo contiene sus planillas, inventario y configuración. Guárdelo en un lugar seguro.</p>
          {backupError && <p role="alert" className="text-xs text-red-700">{backupError}</p>}
          <button
            type="button"
            disabled={backupBusy}
            onClick={async () => {
              setBackupBusy(true);
              setBackupError(null);
              try {
                const response = await fetch('/api/auth/backup/download');
                if (!response.ok) throw new Error('El servidor no pudo generar el respaldo.');
                const blob = await response.blob();
                const url = URL.createObjectURL(blob);
                const anchor = document.createElement('a');
                anchor.href = url;
                anchor.download = `Planilla177-backup-${new Date().toISOString().slice(0,10)}.sqlite3`;
                document.body.appendChild(anchor);
                anchor.click();
                anchor.remove();
                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
              } catch (error) {
                setBackupError(error instanceof Error ? error.message : 'No se pudo descargar el respaldo.');
              } finally {
                setBackupBusy(false);
              }
            }}
            className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{backupBusy ? 'Generando respaldo…' : 'Descargar copia SQLite'}</span>
          </button>
        </div>

        {/* Active Session Box */}
        <div className="bg-white border border-slate-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900">Sesión activa</p>
            <p className="text-xs text-slate-600 truncate">
              Usuario: <span className="font-mono font-medium text-slate-950">{sessionUser}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>
    </div>
  );
};
