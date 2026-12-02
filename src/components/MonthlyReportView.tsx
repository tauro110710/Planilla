import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { PlanillaDocument } from '../types/planilla';
import { rowHasData, formatNumberVE, formatUnitsVE, calculateMonthlyClosingInventory } from '../utils/calculations';

type Props = { savedDocs: PlanillaDocument[] };
import { calculateInventoryLedgerMonth, InventoryLedgerBaseline as LedgerBaseline, InventoryLedgerMovement as LedgerMovement, InventoryLedgerMonthSummary as LedgerMonthRow } from '../utils/inventoryLedger';
type LedgerSnapshot={baselines:LedgerBaseline[];movements:LedgerMovement[]};

type Aggregate = { codigo:string; descripcion:string; inicial:number; entradas:number; entradasValor:number; salidas:number; salidasValor:number; autoconsumo:number; autoconsumoValor:number; retiros:number; retirosValor:number; final:number; finalValor:number; recordedFinal:number; firstDate:string; lastDate:string };
const toISO=(d:string)=>{if(/^\d{4}-\d{2}-\d{2}$/.test(d))return d;const m=d.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return m?m[3]+'-'+m[2]+'-'+m[1]:''};
const asNumber=(v:number|null|undefined)=>v??0;
const monthBounds=(m:string)=>({start:m+'-01',end:m+'-'+String(new Date(Number(m.slice(0,4)),Number(m.slice(5,7)),0).getDate()).padStart(2,'0')});
export const MonthlyReportView:React.FC<Props>=({savedDocs})=>{
 const [ledger,setLedger]=useState<LedgerSnapshot>({baselines:[],movements:[]});
 useEffect(()=>{window.planillaDesktop?.ledgerList().then(setLedger).catch(()=>setLedger({baselines:[],movements:[]}));},[]);

 const [month,setMonth]=useState(new Date().toISOString().slice(0,7));
 const docs=useMemo(()=>{const bounds=monthBounds(month);return savedDocs.filter(d=>{const start=toISO(d.header.periodoDesde||d.header.periodoHasta);const end=toISO(d.header.periodoHasta||d.header.periodoDesde)||start;return Boolean(start&&end&&start<=bounds.end&&end>=bounds.start);}).sort((a,b)=>toISO(a.header.periodoDesde||'').localeCompare(toISO(b.header.periodoDesde||'')));},[savedDocs,month]);
 const ledgerRows=useMemo(()=>ledger.baselines.map(b=>calculateInventoryLedgerMonth(b,ledger.movements,month)).filter((r):r is LedgerMonthRow=>r!==null).sort((a,b)=>a.product_description.localeCompare(b.product_description)),[ledger,month]);
 const rows=useMemo(()=>{
  const map=new Map<string,Aggregate>();
  docs.forEach(d=>d.rows.filter(rowHasData).forEach(r=>{
   const key=(r.codigo.trim().toLowerCase()||r.descripcion.trim().toLowerCase());
   if(!key)return;
   const prev=map.get(key)||{codigo:r.codigo,descripcion:r.descripcion,inicial:0,entradas:0,entradasValor:0,salidas:0,salidasValor:0,autoconsumo:0,autoconsumoValor:0,retiros:0,retirosValor:0,final:0,finalValor:0,recordedFinal:0,firstDate:d.header.periodoDesde||'',lastDate:d.header.periodoHasta||d.header.periodoDesde||''};
   if(!map.has(key)){prev.inicial=asNumber(r.existenciaInicial.unid);}
   prev.entradas+=asNumber(r.entradas.unid);prev.entradasValor+=asNumber(r.entradas.costoTotal);
   prev.salidas+=asNumber(r.salidas.unid);prev.salidasValor+=asNumber(r.salidas.costoTotal);
   prev.autoconsumo+=asNumber(r.autoconsumo.unid);prev.autoconsumoValor+=asNumber(r.autoconsumo.costoTotal);
   prev.retiros+=asNumber(r.retiros.unid);prev.retirosValor+=asNumber(r.retiros.total);
   prev.recordedFinal=asNumber(r.inventarioFinal.unid);prev.finalValor=asNumber(r.inventarioFinal.costoTotal);prev.lastDate=d.header.periodoHasta||d.header.periodoDesde||'';
   map.set(key,prev);
  }));
  const aliases=new Map<string,string>();
  const ledgerOnlyKeys=new Set<string>();
  for(const [key,row] of map){
   if(row.codigo.trim())aliases.set('code:'+row.codigo.trim().toLocaleLowerCase('es'),key);
  }
  ledgerRows.forEach(ledgerRow=>{
   if(ledgerRow.movementCount===0)return;
   const productKey='product:'+ledgerRow.product_id;
   const codeKey=ledgerRow.product_code.trim()?'code:'+ledgerRow.product_code.trim().toLocaleLowerCase('es'):'';
   if(map.has(productKey)||(codeKey&&aliases.has(codeKey)))return;
   const baseline=ledger.baselines.find(item=>item.product_id===ledgerRow.product_id);
   if(!baseline)return;
   const movements=ledger.movements.filter(item=>item.product_id===ledgerRow.product_id);
   const bounds=monthBounds(month);
   const prior=movements.filter(item=>item.movement_date>=baseline.start_date&&item.movement_date<bounds.start);
   const current=movements.filter(item=>item.movement_date>=bounds.start&&item.movement_date<=bounds.end);
   let weightedUnits=baseline.opening_quantity;
   let weightedTotal=baseline.opening_quantity*baseline.unit_cost;
   prior.forEach(item=>{if(item.movement_type==='receipt'||item.movement_type==='adjustment_in'){weightedUnits+=item.quantity;weightedTotal+=item.quantity*item.unit_cost;}});
   const openingUnit=weightedUnits>0?weightedTotal/weightedUnits:baseline.unit_cost;
   let currentWeightedUnits=weightedUnits;
   let currentWeightedTotal=weightedTotal;
   current.forEach(item=>{if(item.movement_type==='receipt'||item.movement_type==='adjustment_in'){currentWeightedUnits+=item.quantity;currentWeightedTotal+=item.quantity*item.unit_cost;}});
   const closingUnit=currentWeightedUnits>0?currentWeightedTotal/currentWeightedUnits:openingUnit;
   const sumValue=(type:string)=>current.filter(item=>item.movement_type===type).reduce((sum,item)=>sum+item.quantity*item.unit_cost,0);
   const row:Aggregate={codigo:ledgerRow.product_code,descripcion:ledgerRow.product_description,inicial:ledgerRow.opening,entradas:ledgerRow.receipt,entradasValor:sumValue('receipt'),salidas:ledgerRow.sale,salidasValor:sumValue('sale'),autoconsumo:ledgerRow.consumption,autoconsumoValor:sumValue('consumption'),retiros:ledgerRow.withdrawal,retirosValor:sumValue('withdrawal'),final:ledgerRow.closing,finalValor:ledgerRow.closing*closingUnit,recordedFinal:ledgerRow.closing,firstDate:baseline.start_date,lastDate:bounds.end};
   map.set(productKey,row);
   ledgerOnlyKeys.add(productKey);
   if(codeKey)aliases.set(codeKey,productKey);
  });
  return [...map.entries()].map(([key,r])=>ledgerOnlyKeys.has(key)?r:{...r,final:calculateMonthlyClosingInventory(r.inicial,r.entradas,r.salidas,r.autoconsumo,r.retiros)}).sort((a,b)=>a.descripcion.localeCompare(b.descripcion));
 },[docs,ledgerRows,ledger,month]);
 const company=docs[0]?.header.empresa||'';
 const discrepancyRows=rows.filter(r=>Math.abs(r.final-r.recordedFinal)>0.01);
 const spanningDocs=docs.filter(d=>{const start=toISO(d.header.periodoDesde||d.header.periodoHasta);const end=toISO(d.header.periodoHasta||d.header.periodoDesde)||start;return Boolean(start&&end&&(start.slice(0,7)!==month||end.slice(0,7)!==month));});
 const fmt=(n:number)=>formatNumberVE(n);
 const exportXlsx=async()=>{
  const wb=new ExcelJS.Workbook();wb.creator='Planilla 177 SENIAT';const ws=wb.addWorksheet('Consolidado mensual');
  ws.addRow(['REPORTE MENSUAL CONSOLIDADO - ART. 177 SENIAT']);ws.addRow(['Empresa',company]);ws.addRow(['Mes',month]);ws.addRow(['Planillas incluidas',docs.length]);ws.addRow([]);
  ws.addRow(['Código','Descripción','Exist. Inicial (unid)','Entradas (unid)','Entradas (Bs/valor)','Salidas (unid)','Salidas (valor)','Autoconsumo (unid)','Autoconsumo (valor)','Retiros (unid)','Retiros (valor)','Inv. Final (unid)','Inv. Final (valor)']);
  rows.forEach(r=>ws.addRow([r.codigo,r.descripcion,r.inicial,r.entradas,r.entradasValor,r.salidas,r.salidasValor,r.autoconsumo,r.autoconsumoValor,r.retiros,r.retirosValor,r.final,r.finalValor]));
  ws.columns.forEach(c=>c.width=18);ws.getColumn(2).width=36;ws.getRow(1).font={bold:true,size:14};ws.getRow(6).font={bold:true};ws.views=[{state:'frozen',ySplit:6}];
  const kardex=wb.addWorksheet('Kardex mensual');
  kardex.addRow(['KARDEX CRONOLÓGICO · CONSOLIDADO MENSUAL']);kardex.addRow(['Mes',month]);kardex.addRow([]);
  kardex.addRow(['Código','Artículo','Saldo inicial','Entradas','Ventas/Salidas','Autoconsumo','Retiros','Ajustes +','Ajustes -','Saldo cierre','Movimientos']);
  ledgerRows.forEach(r=>kardex.addRow([r.product_code,r.product_description,r.opening,r.receipt,r.sale,r.consumption,r.withdrawal,r.adjustmentIn,r.adjustmentOut,r.closing,r.movementCount]));
  kardex.columns.forEach(col=>col.width=18);kardex.getColumn(2).width=38;kardex.getRow(4).font={bold:true};kardex.views=[{state:'frozen',ySplit:4}];
  const buf=await wb.xlsx.writeBuffer();const blob=new Blob([buf],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='Reporte-Mensual-177-'+month+'.xlsx';a.click();URL.revokeObjectURL(url);
 };
 const exportPdf=()=>{
  const pdf=new jsPDF({orientation:'landscape',format:'letter'});pdf.setFontSize(14);pdf.text('REPORTE MENSUAL CONSOLIDADO - ART. 177 SENIAT',8,12);pdf.setFontSize(10);pdf.text('Empresa: '+company+' | Mes: '+month+' | Planillas: '+docs.length,8,19);
  autoTable(pdf,{startY:24,head:[['Código','Descripción','Exist. Inicial','Entradas','Salidas','Autoconsumo','Retiros','Inv. Final','Valor Entradas','Valor Salidas','Valor Autocons.','Valor Retiros','Valor Final']],body:rows.map(r=>[r.codigo,r.descripcion,formatUnitsVE(r.inicial),formatUnitsVE(r.entradas),formatUnitsVE(r.salidas),formatUnitsVE(r.autoconsumo),formatUnitsVE(r.retiros),formatUnitsVE(r.final),fmt(r.entradasValor),fmt(r.salidasValor),fmt(r.autoconsumoValor),fmt(r.retirosValor),fmt(r.finalValor)]),styles:{fontSize:6,cellPadding:1.2},headStyles:{fontSize:6},margin:6});
  if(ledgerRows.length){pdf.addPage('landscape');pdf.setFontSize(13);pdf.text('KARDEX CRONOLÓGICO · '+month,8,12);autoTable(pdf,{startY:18,head:[['Código','Artículo','Saldo inicial','Entradas','Ventas','Autoconsumo','Retiros','Ajustes +','Ajustes -','Saldo cierre']],body:ledgerRows.map(r=>[r.product_code,r.product_description,formatUnitsVE(r.opening),formatUnitsVE(r.receipt),formatUnitsVE(r.sale),formatUnitsVE(r.consumption),formatUnitsVE(r.withdrawal),formatUnitsVE(r.adjustmentIn),formatUnitsVE(r.adjustmentOut),formatUnitsVE(r.closing)]),styles:{fontSize:7,cellPadding:1.5},margin:6});}
  pdf.save('Reporte-Mensual-177-'+month+'.pdf');
 };
 <section className="border border-slate-200 p-3 sm:p-4 bg-slate-50 space-y-2"><h2 className="font-bold text-sm text-[#12304a]">Kardex cronológico · apertura, movimientos y cierre</h2>{ledgerRows.some(r=>r.start_date!==month+'-01'&&r.start_date.startsWith(month))&&<div role="alert" className="border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">Este mes incluye una conciliación inicial posterior al día 1. El saldo mostrado como apertura es el punto de conciliación, no una reconstrucción histórica de días anteriores a esa fecha.</div>}<p className="text-xs text-slate-600">El saldo inicial se reconstruye desde la apertura conciliada y los movimientos anteriores. El cierre pasa automáticamente como apertura del mes siguiente.</p><div className="overflow-x-auto"><table className="min-w-[900px] w-full text-xs border-collapse tabular-nums"><thead><tr className="bg-white text-slate-700">{['Código','Artículo','Apertura mes','Entradas','Ventas/Salidas','Autoconsumo','Retiros','Ajustes +','Ajustes −','Cierre calculado','Mov.'].map(h=><th key={h} className="border px-2 py-2 text-left">{h}</th>)}</tr></thead><tbody>{ledgerRows.map(r=><tr key={r.product_id}><td className="border px-2 py-1">{r.product_code}</td><td className="border px-2 py-1">{r.product_description}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(r.opening)}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(r.receipt)}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(r.sale)}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(r.consumption)}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(r.withdrawal)}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(r.adjustmentIn)}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(r.adjustmentOut)}</td><td className="border px-2 py-1 text-right font-semibold">{formatUnitsVE(r.closing)}</td><td className="border px-2 py-1 text-right">{r.movementCount}</td></tr>)}</tbody></table>{ledgerRows.length===0&&<p className="text-xs text-slate-500 py-3">No hay aperturas conciliadas para el Kardex.</p>}</div></section>
 return <div className="bg-white border border-slate-200 p-4 sm:p-6 space-y-4"><div className="flex flex-wrap justify-between gap-3 items-end"><div><h1 className="text-lg font-bold text-[#12304a]">Reporte Mensual Consolidado</h1><p className="text-sm text-slate-600">Combina la planilla guardada con el Kardex cronológico, que calcula aperturas y cierres por mes desde movimientos fechados.</p></div><label className="text-sm font-medium">Mes <input type="month" value={month} onChange={e=>setMonth(e.target.value)} className="ml-2 border rounded p-2"/></label></div><div className="flex flex-wrap gap-2"><button disabled={!docs.length&&!ledgerRows.length} onClick={()=>void exportXlsx()} className="inline-flex gap-2 items-center px-3 py-2 rounded-md text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white transition-colors disabled:opacity-40"><FileSpreadsheet size={16}/> Exportar Excel</button><button disabled={!docs.length&&!ledgerRows.length} onClick={exportPdf} className="inline-flex gap-2 items-center px-3 py-2 rounded-md text-xs font-semibold bg-[#12304a] hover:bg-[#0d2438] text-white transition-colors disabled:opacity-40"><FileText size={16}/> Exportar PDF</button></div><div className="text-sm text-slate-600">Documentos encontrados: <b>{docs.length}</b> · Artículos consolidados: <b>{rows.length}</b> (planillas + Kardex, sin duplicar)</div>{discrepancyRows.length>0&&<div role="alert" className="border border-amber-300 bg-amber-50 text-amber-900 p-3 rounded text-xs"><strong>Reconciliación pendiente:</strong> {discrepancyRows.length} producto(s) tienen un inventario final registrado distinto al calculado por movimientos. El consolidado muestra el saldo calculado (existencia inicial + entradas − salidas − autoconsumo − retiros), no el saldo final guardado. Revise los registros de origen.</div>}{spanningDocs.length>0&&<div role="alert" className="border border-blue-200 bg-blue-50 text-blue-900 p-3 rounded text-xs"><strong>Períodos que atraviesan meses:</strong> {spanningDocs.length} planilla(s) incluyen fechas fuera del mes seleccionado. Se muestran por solapamiento, pero sus movimientos no pueden prorratearse por día con los datos actuales.</div>}<div className="overflow-x-auto"><table className="min-w-[1100px] w-full text-xs border-collapse tabular-nums"><thead><tr className="bg-slate-50 text-slate-700">{['Código','Descripción','Exist. inicial','Entradas','Salidas','Autoconsumo','Retiros','Inv. final','Val. entradas','Val. salidas','Val. autocons.','Val. retiros','Val. final'].map(h=><th key={h} className="border px-2 py-2 text-left">{h}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={r.codigo+'-'+i} className="hover:bg-slate-50"><td className="border px-2 py-1">{r.codigo}</td><td className="border px-2 py-1">{r.descripcion}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(r.inicial)}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(r.entradas)}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(r.salidas)}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(r.autoconsumo)}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(r.retiros)}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(r.final)}</td><td className="border px-2 py-1 text-right">{fmt(r.entradasValor)}</td><td className="border px-2 py-1 text-right">{fmt(r.salidasValor)}</td><td className="border px-2 py-1 text-right">{fmt(r.autoconsumoValor)}</td><td className="border px-2 py-1 text-right">{fmt(r.retirosValor)}</td><td className="border px-2 py-1 text-right">{fmt(r.finalValor)}</td></tr>)}</tbody></table></div>{!rows.length&&<p className="py-10 text-center text-slate-500">No hay planillas guardadas ni movimientos de Kardex para este mes.</p>}{!docs.length&&rows.length>0&&<p className="text-xs text-amber-700">No hay planillas guardadas para este mes; se muestran los productos del Kardex cronológico.</p>}</div>;
};
