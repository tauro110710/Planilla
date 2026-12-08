import React, { useEffect, useState } from 'react';
import { Building2, Check, Copy, LogOut, Download, Database, ShieldCheck, AlertTriangle, RotateCcw } from 'lucide-react';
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
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [integrityBusy, setIntegrityBusy] = useState(false);
  const [integrityResult, setIntegrityResult] = useState<{ok: boolean; message: string; checkedAt?: string} | null>(null);
  const [showFactoryReset, setShowFactoryReset] = useState(false);
  const [factoryResetConfirmed, setFactoryResetConfirmed] = useState(false);
  const [factoryResetBusy, setFactoryResetBusy] = useState(false);
  const [factoryResetError, setFactoryResetError] = useState<string | null>(null);

  const executeFactoryReset = async () => {
    if (!factoryResetConfirmed || factoryResetBusy) return;
    setFactoryResetBusy(true);
    setFactoryResetError(null);
    try {
      const result = await window.planillaDesktop?.dataFactoryReset();
      if (!result?.success || !result.restarting) throw new Error('SQLite no confirmó el reinicio de fábrica.');
    } catch (error) {
      setFactoryResetBusy(false);
      setFactoryResetError(error instanceof Error ? error.message : 'No se pudo ejecutar el Reset de Fábrica.');
    }
  };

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
                placeholder="Ej. Comercializadora Ejemplo, C.A."
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-md text-slate-950 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#12304a]"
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
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-md text-slate-950 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#12304a]"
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
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#12304a] rounded-md hover:bg-[#0d2438] transition-colors"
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
              const result = await window.planillaDesktop?.dataIntegrity();
              if (!result) throw new Error('Backend local integrado no disponible.');
              setIntegrityResult(result);
            } catch (error) {
              setIntegrityResult({ ok: false, message: error instanceof Error ? error.message : 'Error de integridad.' });
            } finally {
              setIntegrityBusy(false);
            }
          }} className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-[#12304a] rounded-md hover:bg-[#0d2438] disabled:opacity-50">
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
                const result = await window.planillaDesktop?.dataBackup();
                if (!result) throw new Error('Backend local integrado no disponible.');
                if (result.canceled) setBackupError('Respaldo cancelado.');
                else if (result.saved) setBackupError(null);
              } catch (error) {
                setBackupError(error instanceof Error ? error.message : 'No se pudo descargar el respaldo.');
              } finally {
                setBackupBusy(false);
              }
            }}
            className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-[#12304a] rounded-md hover:bg-[#0d2438] disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{backupBusy ? 'Generando respaldo…' : 'Descargar copia SQLite'}</span>
          </button>

          <button
            type="button"
            disabled={restoreBusy}
            onClick={async () => {
              if (!window.confirm('Restaurar reemplazará los datos actuales con el respaldo seleccionado. Se creará primero una copia de seguridad del estado actual y la aplicación se reiniciará. ¿Desea continuar?')) return;
              setRestoreBusy(true);
              setBackupError(null);
              try {
                const result = await window.planillaDesktop?.dataRestore();
                if (!result) throw new Error('Backend local integrado no disponible.');
                if (result.canceled) setBackupError('Restauración cancelada.');
                else if (!result.restored || !result.restarting) throw new Error('SQLite no confirmó la restauración y reinicio.');
              } catch (error) {
                setRestoreBusy(false);
                setBackupError(error instanceof Error ? error.message : 'No se pudo restaurar el respaldo.');
              }
            }}
            className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{restoreBusy ? 'Validando y restaurando…' : 'Restaurar desde respaldo SQLite'}</span>
          </button>
        </div>

        {/* Factory reset */}
        <div className="bg-white border border-red-200 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-red-100 pb-2.5">
            <AlertTriangle className="w-4 h-4 text-red-700" />
            <h2 className="text-xs font-bold text-red-900">Reset de Fábrica</h2>
          </div>
          <p className="text-xs text-slate-600">Reinicia Planilla Art.177 como una instalación nueva y elimina de SQLite local los usuarios, planillas, historial, inventario, movimientos y configuraciones. La licencia y los archivos del programa se conservan.</p>
          <button type="button" onClick={() => { setFactoryResetConfirmed(false); setFactoryResetError(null); setShowFactoryReset(true); }} className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-red-700 rounded-md hover:bg-red-800">
            <RotateCcw className="w-3.5 h-3.5" /> Reset de Fábrica
          </button>
        </div>

        {showFactoryReset && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="factory-reset-title">
            <div className="w-full max-w-lg bg-white border border-red-200 shadow-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-red-50 text-red-700 rounded-full"><AlertTriangle className="w-6 h-6" /></div>
                <div><h2 id="factory-reset-title" className="text-lg font-bold text-slate-950">Confirmar Reset de Fábrica</h2><p className="text-xs text-red-700 font-semibold">Esta acción es irreversible.</p></div>
              </div>
              <p className="text-sm text-slate-700">Se borrará toda la información guardada en SQLite local: usuarios y sesiones, planillas actuales e históricas, productos, existencias, Kardex, movimientos y preferencias. La aplicación se cerrará y abrirá nuevamente para crear el usuario administrador desde cero.</p>
              <p className="text-xs text-slate-600">La licencia activada y los componentes instalados se conservarán. Si necesitas conservar información, descarga primero una copia SQLite desde el apartado de respaldo.</p>
              <label className="flex items-start gap-2 p-3 border border-red-200 bg-red-50 text-xs text-red-950 cursor-pointer">
                <input type="checkbox" checked={factoryResetConfirmed} onChange={e => setFactoryResetConfirmed(e.target.checked)} disabled={factoryResetBusy} className="mt-0.5 rounded border-red-400" />
                <span>Entiendo que se eliminarán definitivamente los datos locales y deseo restablecer el programa de fábrica.</span>
              </label>
              {factoryResetError && <p role="alert" className="text-xs text-red-700">{factoryResetError}</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" onClick={() => setShowFactoryReset(false)} disabled={factoryResetBusy} className="px-4 py-2 border border-slate-300 rounded-md text-xs font-semibold text-slate-700">Cancelar</button>
                <button type="button" onClick={() => void executeFactoryReset()} disabled={!factoryResetConfirmed || factoryResetBusy} className="inline-flex items-center gap-2 px-4 py-2 bg-red-700 text-white rounded-md text-xs font-semibold disabled:opacity-40">
                  <RotateCcw className="w-3.5 h-3.5" /> {factoryResetBusy ? 'Restableciendo…' : 'Confirmar y borrar todo'}
                </button>
              </div>
            </div>
          </div>
        )}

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
