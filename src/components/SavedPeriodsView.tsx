import React, { useMemo, useState } from 'react';
import { FolderOpen, Trash2, FilePlus2, CalendarDays } from 'lucide-react';
import { PlanillaDocument } from '../types/planilla';
import { computePlanillaTotals, formatNumberVE, rowHasData } from '../utils/calculations';

interface SavedPeriodsViewProps {
  savedDocs: PlanillaDocument[];
  activeDocId: string;
  onLoadDoc: (doc: PlanillaDocument) => void;
  onDeleteDoc: (id: string) => void;
  onCreateNew: () => void;
}

export const SavedPeriodsView: React.FC<SavedPeriodsViewProps> = ({
  savedDocs,
  activeDocId,
  onLoadDoc,
  onDeleteDoc,
    onCreateNew,
}) => {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const toISO = (value: string) => {
    if (!value) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
  };
  const filteredDocs = useMemo(() => savedDocs.filter((d) => {
    const start = toISO(d.header.periodoDesde);
    const end = toISO(d.header.periodoHasta) || start;
    return (!fromDate || (end && end >= fromDate)) && (!toDate || (start && start <= toDate));
  }), [savedDocs, fromDate, toDate]);
  return (
    <div className="bg-white border border-slate-200 p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Historial de Planillas Guardadas</h1>
          <p className="text-sm text-slate-600 mt-1">
            Acceda a sus períodos registrados localmente para editarlos o volver a exportarlos en PDF y Excel.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#12304a] rounded-md hover:bg-[#0d2438] transition-colors whitespace-nowrap"
        >
          <FilePlus2 className="w-4 h-4" />
          <span>Nueva Planilla en Blanco</span>
        </button>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-md border border-slate-200 bg-slate-50 p-3" aria-label="Consultar planillas por fecha">
        <div className="min-w-[160px]">
          <label htmlFor="history-from" className="block text-xs font-semibold text-slate-700 mb-1">Desde</label>
          <div className="relative">
            <input id="history-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-3 py-2 pr-9 text-sm" />
            <CalendarDays className="pointer-events-none absolute right-2 top-2.5 h-4 w-4 text-slate-500" />
          </div>
        </div>
        <div className="min-w-[160px]">
          <label htmlFor="history-to" className="block text-xs font-semibold text-slate-700 mb-1">Hasta</label>
          <div className="relative">
            <input id="history-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-3 py-2 pr-9 text-sm" />
            <CalendarDays className="pointer-events-none absolute right-2 top-2.5 h-4 w-4 text-slate-500" />
          </div>
        </div>
        <button type="button" onClick={() => {setFromDate('');setToDate('');}} className="rounded border border-slate-300 bg-white px-3 py-2 text-xs font-medium hover:bg-slate-100">Limpiar período</button>
        <span className="text-xs text-slate-500">{filteredDocs.length} planilla(s) encontrada(s)</span>
      </div>
\n      {savedDocs.length === 0 ? (
        <div className="py-12 text-center space-y-2 border border-dashed border-slate-200">
          <p className="text-sm font-medium text-slate-800">
            Aún no hay planillas guardadas en la base de datos local.
          </p>
          <p className="text-xs text-slate-500">
            Haga clic en &ldquo;Guardar Período&rdquo; desde la vista de la planilla oficial para conservar una copia.
          </p>
        </div>
      ) : filteredDocs.length === 0 ? (
        <div className="py-8 text-center border border-dashed border-slate-200">
          <p className="text-sm font-medium text-slate-800">No hay planillas guardadas en ese período.</p>
          <p className="text-xs text-slate-500 mt-1">Cambie las fechas o limpie el filtro para ver el historial.</p>
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-200">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
                <th className="py-2.5 px-3">Empresa</th>
                <th className="py-2.5 px-3">RIF</th>
                <th className="py-2.5 px-3">Período</th>
                <th className="py-2.5 px-3 text-right">Artículos</th>
                <th className="py-2.5 px-3 text-right">Inv. Final Total</th>
                <th className="py-2.5 px-3">Actualizado</th>
                <th className="py-2.5 px-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filteredDocs.map((doc) => {
                const activeItems = doc.rows.filter(rowHasData);
                const totals = computePlanillaTotals(activeItems);
                const isCurrent = doc.id === activeDocId;
                return (
                  <tr key={doc.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 px-3 font-medium text-slate-900">
                      {doc.header.empresa || 'Sin razón social'}
                      {isCurrent && (
                        <span className="ml-2 text-[11px] font-normal text-slate-500">
                          (Activa)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-700">
                      {doc.header.rif || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 font-mono">
                      {doc.header.periodoDesde || '—'} / {doc.header.periodoHasta || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                      {activeItems.length}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatNumberVE(totals.inventarioFinal.costoTotal)}
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 font-mono tabular-nums">
                      {new Date(doc.updatedAt).toLocaleDateString('es-VE')}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onLoadDoc(doc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span>Abrir</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm('¿Eliminar esta planilla guardada? Esta acción no se puede deshacer.')) onDeleteDoc(doc.id);
                          }}
                          aria-label="Eliminar planilla guardada"
                          className="p-1.5 text-slate-400 hover:text-red-700 rounded-md transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
