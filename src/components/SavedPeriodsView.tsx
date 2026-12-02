import React, { useMemo, useState } from 'react';
import { FolderOpen, Trash2, FilePlus2, CalendarDays, Eye, Printer, FileDown, FileSpreadsheet, Share2, X } from 'lucide-react';
import { PlanillaDocument } from '../types/planilla';
import { computePlanillaTotals, formatNumberVE, formatUnitsVE, rowHasData } from '../utils/calculations';

type ShareFormat = 'pdf' | 'excel';
interface SavedPeriodsViewProps {
  savedDocs: PlanillaDocument[];
  activeDocId: string;
  onLoadDoc: (doc: PlanillaDocument) => void;
  onDeleteDoc: (id: string) => void;
  onCreateNew: () => void;
  onExportPdf: (doc: PlanillaDocument) => void;
  onExportExcel: (doc: PlanillaDocument) => void;
  onPrint: (doc: PlanillaDocument) => void;
  onShare: (doc: PlanillaDocument, format: ShareFormat) => void | Promise<void>;
}

export const SavedPeriodsView: React.FC<SavedPeriodsViewProps> = ({
  savedDocs, activeDocId, onLoadDoc, onDeleteDoc, onCreateNew,
  onExportPdf, onExportExcel, onPrint, onShare,
}) => {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [previewDoc, setPreviewDoc] = useState<PlanillaDocument | null>(null);
  const toISO = (value: string) => {
    if (!value) return '';
    if (/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return value;
    const match = value.match(/^(\\d{2})\\/(\\d{2})\\/(\\d{4})$/);
    return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
  };
  const filteredDocs = useMemo(() => savedDocs.filter((d) => {
    const start = toISO(d.header.periodoDesde);
    const end = toISO(d.header.periodoHasta) || start;
    return (!fromDate || (end && end >= fromDate)) && (!toDate || (start && start <= toDate));
  }), [savedDocs, fromDate, toDate]);
  const previewRows = previewDoc?.rows.filter(rowHasData) ?? [];
  const totals = previewDoc ? computePlanillaTotals(previewRows) : null;
  const cell = (value: number | null, units = false) => units ? formatUnitsVE(value) : formatNumberVE(value);
  return (
    <div className="bg-white border border-slate-200 p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Historial de Planillas Guardadas</h1>
          <p className="text-sm text-slate-600 mt-1">Consulte cada planilla por fecha, revise su vista previa y vuelva a imprimirla, descargarla o compartirla.</p>
        </div>
        <button type="button" onClick={onCreateNew} className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#12304a] rounded-md hover:bg-[#0d2438] whitespace-nowrap">
          <FilePlus2 className="w-4 h-4" /><span>Nueva Planilla en Blanco</span>
        </button>
      </div>
      <div className="flex flex-wrap items-end gap-3 rounded-md border border-slate-200 bg-slate-50 p-3" aria-label="Consultar planillas por fecha">
        <div className="min-w-[160px]">
          <label htmlFor="history-from" className="block text-xs font-semibold text-slate-700 mb-1">Desde</label>
          <input id="history-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm" />
        </div>
        <div className="min-w-[160px]">
          <label htmlFor="history-to" className="block text-xs font-semibold text-slate-700 mb-1">Hasta</label>
          <input id="history-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm" />
        </div>
        <button type="button" onClick={() => {setFromDate('');setToDate('');}} className="rounded border border-slate-300 bg-white px-3 py-2 text-xs font-medium hover:bg-slate-100">Limpiar período</button>
        <span className="text-xs text-slate-500">{filteredDocs.length} planilla(s) encontrada(s)</span>
      </div>
      {savedDocs.length === 0 ? (
        <div className="py-12 text-center space-y-2 border border-dashed border-slate-200">
          <p className="text-sm font-medium text-slate-800">Aún no hay planillas guardadas en la base de datos local.</p>
          <p className="text-xs text-slate-500">Use «Guardar» desde la Planilla Oficial para conservar una copia.</p>
        </div>
      ) : filteredDocs.length === 0 ? (
        <div className="py-8 text-center border border-dashed border-slate-200">
          <p className="text-sm font-medium text-slate-800">No hay planillas guardadas en ese período.</p>
          <p className="text-xs text-slate-500 mt-1">Cambie las fechas o limpie el filtro para ver el historial.</p>
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-200">
          <table className="w-full text-left border-collapse">
            <thead><tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
              <th className="py-2.5 px-3">Empresa</th><th className="py-2.5 px-3">RIF</th><th className="py-2.5 px-3">Período</th>
              <th className="py-2.5 px-3 text-right">Artículos</th><th className="py-2.5 px-3 text-right">Inv. Final Total</th><th className="py-2.5 px-3">Actualizado</th><th className="py-2.5 px-3 text-right">Acciones</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filteredDocs.map((doc) => {
                const activeItems = doc.rows.filter(rowHasData);
                const docTotals = computePlanillaTotals(activeItems);
                return <tr key={doc.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-medium text-slate-900">{doc.header.empresa || 'Sin razón social'}{doc.id===activeDocId&&<span className="ml-2 text-slate-500">(Activa)</span>}</td>
                  <td className="py-2.5 px-3 font-mono">{doc.header.rif || '—'}</td>
                  <td className="py-2.5 px-3 font-mono">{doc.header.periodoDesde || '—'} / {doc.header.periodoHasta || '—'}</td>
                  <td className="py-2.5 px-3 text-right font-mono">{activeItems.length}</td>
                  <td className="py-2.5 px-3 text-right font-mono font-medium">{formatNumberVE(docTotals.inventarioFinal.costoTotal)}</td>
                  <td className="py-2.5 px-3 font-mono text-slate-500">{new Date(doc.updatedAt).toLocaleDateString('es-VE')}</td>
                  <td className="py-2.5 px-3 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      <button type="button" onClick={()=>setPreviewDoc(doc)} className="inline-flex items-center gap-1 px-2 py-1 border border-slate-300 rounded hover:bg-slate-100"><Eye className="w-3.5 h-3.5"/>Vista previa</button>
                      <button type="button" onClick={()=>onLoadDoc(doc)} className="inline-flex items-center gap-1 px-2 py-1 border border-slate-300 rounded hover:bg-slate-100"><FolderOpen className="w-3.5 h-3.5"/>Abrir</button>
                      <button type="button" onClick={()=>{if(window.confirm('¿Eliminar esta planilla guardada? Esta acción no se puede deshacer.'))onDeleteDoc(doc.id);}} aria-label="Eliminar planilla guardada" className="p-1.5 text-slate-400 hover:text-red-700 rounded"><Trash2 className="w-3.5 h-3.5"/></button>
                    </div>
                  </td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
      )}
      {previewDoc && (
        <div className="fixed inset-0 z-[100] bg-slate-950/60 p-2 sm:p-6 flex items-center justify-center" role="dialog" aria-modal="true" aria-label="Vista previa de planilla guardada">
          <section className="bg-white w-full max-w-[1400px] max-h-[95vh] overflow-hidden rounded-lg shadow-2xl flex flex-col">
            <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200">
              <div><h2 className="font-bold text-slate-900">Vista previa de planilla</h2><p className="text-xs text-slate-500">{previewDoc.header.empresa} · {previewDoc.header.periodoDesde || '—'} / {previewDoc.header.periodoHasta || '—'}</p></div>
              <button type="button" onClick={()=>setPreviewDoc(null)} aria-label="Cerrar vista previa" className="p-2 rounded hover:bg-slate-100"><X className="w-5 h-5"/></button>
            </header>
            <div className="overflow-auto p-4 space-y-3">
              <div className="text-center"><h3 className="font-bold text-sm">CONTROL DE ENTRADAS Y SALIDAS DE INVENTARIOS.</h3><p className="font-bold text-xs">ARTÍCULO 177 REGLAMENTO DE LA LEY DE ISLR</p></div>
              <div className="text-xs font-semibold">EMPRESA: {previewDoc.header.empresa || '—'} · RIF: {previewDoc.header.rif || '—'}</div>
              <div className="text-xs">PERÍODO: DESDE {previewDoc.header.periodoDesde || '—'} HASTA {previewDoc.header.periodoHasta || '—'}</div>
              <div className="overflow-x-auto border border-slate-900">
                <table className="min-w-[1200px] w-full border-collapse text-[10px]">
                  <thead className="bg-slate-100"><tr>
                    <th rowSpan={2} className="border border-slate-900 p-1">CÓDIGO</th><th rowSpan={2} className="border border-slate-900 p-1">DESCRIPCIÓN</th>
                    {['EXISTENCIA INICIAL','ENTRADAS (Compras)','SALIDAS (Ventas)','AUTOCONSUMO'].map((label)=><th key={label} colSpan={3} className="border border-slate-900 p-1">{label}</th>)}
                    <th colSpan={2} className="border border-slate-900 p-1">RETIROS</th><th colSpan={3} className="border border-slate-900 p-1">INVENTARIO FINAL</th>
                  </tr><tr>{Array.from({length:4}).flatMap((_,i)=>['UNID.','COSTO UNIT.','COSTO TOTAL'].map((x,j)=><th key={i+'-'+j} className="border border-slate-900 p-1">{x}</th>))}<th className="border border-slate-900 p-1">UNID.</th><th className="border border-slate-900 p-1">TOTAL</th>{['UNID.','COSTO UNIT.','COSTO TOTAL'].map((x,j)=><th key={'final-'+j} className="border border-slate-900 p-1">{x}</th>)}</tr></thead>
                  <tbody>{previewRows.map(row=><tr key={row.id}>
                    <td className="border border-slate-900 p-1">{row.codigo}</td><td className="border border-slate-900 p-1">{row.descripcion}</td>
                    {[row.existenciaInicial,row.entradas,row.salidas,row.autoconsumo].map((section,i)=><React.Fragment key={i}>
                      <td className="border border-slate-900 p-1 text-right">{cell(section.unid,true)}</td><td className="border border-slate-900 p-1 text-right">{cell(section.costoUnit)}</td><td className="border border-slate-900 p-1 text-right">{cell(section.costoTotal)}</td>
                    </React.Fragment>)}
                    <td className="border border-slate-900 p-1 text-right">{cell(row.retiros.unid,true)}</td><td className="border border-slate-900 p-1 text-right">{cell(row.retiros.total)}</td>
                    <td className="border border-slate-900 p-1 text-right">{cell(row.inventarioFinal.unid,true)}</td><td className="border border-slate-900 p-1 text-right">{cell(row.inventarioFinal.costoUnit)}</td><td className="border border-slate-900 p-1 text-right">{cell(row.inventarioFinal.costoTotal)}</td>
                  </tr>)}</tbody>
                  {totals&&<tfoot className="bg-slate-100 font-bold"><tr><td colSpan={2} className="border border-slate-900 p-1 text-right">TOTALES</td><td className="border border-slate-900 p-1 text-right">{cell(totals.existenciaInicial.unid,true)}</td><td className="border border-slate-900 p-1"></td><td className="border border-slate-900 p-1 text-right">{cell(totals.existenciaInicial.costoTotal)}</td><td className="border border-slate-900 p-1 text-right">{cell(totals.entradas.unid,true)}</td><td className="border border-slate-900 p-1"></td><td className="border border-slate-900 p-1 text-right">{cell(totals.entradas.costoTotal)}</td><td className="border border-slate-900 p-1 text-right">{cell(totals.salidas.unid,true)}</td><td className="border border-slate-900 p-1"></td><td className="border border-slate-900 p-1 text-right">{cell(totals.salidas.costoTotal)}</td><td className="border border-slate-900 p-1 text-right">{cell(totals.autoconsumo.unid,true)}</td><td className="border border-slate-900 p-1"></td><td className="border border-slate-900 p-1 text-right">{cell(totals.autoconsumo.costoTotal)}</td><td className="border border-slate-900 p-1 text-right">{cell(totals.retiros.unid,true)}</td><td className="border border-slate-900 p-1 text-right">{cell(totals.retiros.total)}</td><td className="border border-slate-900 p-1 text-right">{cell(totals.inventarioFinal.unid,true)}</td><td className="border border-slate-900 p-1"></td><td className="border border-slate-900 p-1 text-right">{cell(totals.inventarioFinal.costoTotal)}</td></tr></tfoot>}
                </table>
              </div>
            </div>
            <footer className="flex flex-wrap items-center justify-end gap-2 p-3 border-t border-slate-200 bg-slate-50">
              <button type="button" onClick={()=>onPrint(previewDoc)} className="inline-flex items-center gap-2 px-3 py-2 text-xs border border-slate-300 rounded bg-white"><Printer className="w-4 h-4"/>Imprimir</button>
              <button type="button" onClick={()=>onExportPdf(previewDoc)} className="inline-flex items-center gap-2 px-3 py-2 text-xs text-white rounded bg-[#12304a]"><FileDown className="w-4 h-4"/>Descargar PDF</button>
              <button type="button" onClick={()=>onExportExcel(previewDoc)} className="inline-flex items-center gap-2 px-3 py-2 text-xs text-white rounded bg-emerald-700"><FileSpreadsheet className="w-4 h-4"/>Descargar Excel</button>
              <button type="button" onClick={()=>void onShare(previewDoc,'pdf')} className="inline-flex items-center gap-2 px-3 py-2 text-xs border border-slate-300 rounded bg-white"><Share2 className="w-4 h-4"/>Compartir PDF</button>
              <button type="button" onClick={()=>void onShare(previewDoc,'excel')} className="inline-flex items-center gap-2 px-3 py-2 text-xs border border-slate-300 rounded bg-white"><Share2 className="w-4 h-4"/>Compartir Excel</button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
};
