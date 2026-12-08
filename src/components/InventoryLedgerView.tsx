import React, { useEffect, useMemo, useState } from 'react';
import { Search, RefreshCw, Package } from 'lucide-react';
import { InventoryProduct } from '../types/planilla';
import { formatNumberVE, formatUnitsVE } from '../utils/calculations';
import { calculateInventoryLedgerBalance, inventoryLedgerSignedQuantity } from '../utils/inventoryLedger';

type LedgerType = 'receipt' | 'sale' | 'consumption' | 'withdrawal' | 'adjustment_in' | 'adjustment_out';
type Baseline = { product_id:string; product_code:string; product_description:string; start_date:string; opening_quantity:number; unit_cost:number; note:string; created_at:string; updated_at:string };
type Movement = { id:string; product_id:string; movement_date:string; movement_type:LedgerType; quantity:number; unit_cost:number; note:string; source_document:string; created_at:string };
type LedgerData = { baselines:Baseline[]; movements:Movement[] };
const labels:Record<LedgerType,string>={receipt:'Compra / entrada',sale:'Venta',consumption:'Autoconsumo',withdrawal:'Retiro',adjustment_in:'Ajuste positivo',adjustment_out:'Ajuste negativo'};
const signed=inventoryLedgerSignedQuantity;
const operationLabels:Record<string,string>={opening:'Existencia inicial',purchase:'Compra del proveedor',return:'Devolución de mercancía',supplier_delivery:'Nota de entrega del proveedor',sale:'Venta',consumption:'Autoconsumo',donation:'Donación',collaboration:'Colaboración',withdrawal:'Retiro',shrinkage:'Merma',loss:'Pérdida',theft:'Robo',adjustment_in:'Ajuste positivo (+)',adjustment_out:'Ajuste negativo (-)'};
const movementLabel=(movement:Movement)=>operationLabels[movement.source_document]||labels[movement.movement_type];

export const InventoryLedgerView:React.FC<{products:InventoryProduct[]}> = ({products}) => {
 const [data,setData]=useState<LedgerData>({baselines:[],movements:[]});
 const [query,setQuery]=useState('');
 const [selectedId,setSelectedId]=useState('');
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState('');
 const load=async()=>{setLoading(true);setError('');try{const result=await window.planillaDesktop?.ledgerList();if(result)setData(result);}catch(e){setError(e instanceof Error?e.message:'No se pudo consultar el Kardex.');}finally{setLoading(false);}};
 useEffect(()=>{void load();},[]);
 const filtered=useMemo(()=>{const q=query.trim().toLocaleLowerCase('es');if(!q)return products.slice(0,30);return products.filter(p=>[p.codigo,p.descripcion,p.categoria].some(v=>v.toLocaleLowerCase('es').includes(q))).sort((a,b)=>{const aa=(a.codigo+' '+a.descripcion).toLocaleLowerCase('es'),bb=(b.codigo+' '+b.descripcion).toLocaleLowerCase('es');return aa.indexOf(q)-bb.indexOf(q);}).slice(0,30);},[products,query]);
 const selected=products.find(p=>p.id===selectedId)||null;
 const baseline=data.baselines.find(b=>b.product_id===selectedId);
 const movements=data.movements.filter(m=>m.product_id===selectedId).sort((a,b)=>b.movement_date.localeCompare(a.movement_date)||b.created_at.localeCompare(a.created_at));
 const balance=baseline?calculateInventoryLedgerBalance(baseline,data.movements,new Date().toISOString().slice(0,10)):null;
 return <div className="space-y-4">
  <section className="bg-white border border-slate-200 p-4 sm:p-5">
   <div className="flex items-start justify-between gap-3"><div><h1 className="text-xl font-bold text-slate-950">Kardex de inventario</h1><p className="text-sm text-slate-600 mt-1">Consulta la tarjeta y el historial de un producto. Los movimientos se registran únicamente desde Planilla Oficial.</p></div><button type="button" onClick={()=>void load()} disabled={loading} aria-label="Actualizar Kardex" className="inline-flex items-center gap-2 px-3 py-2 border border-slate-300 rounded-md text-xs font-semibold hover:bg-slate-50 disabled:opacity-50"><RefreshCw className="w-3.5 h-3.5"/>{loading?'Actualizando…':'Actualizar'}</button></div>
   <div className="mt-4 relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400"/><input value={query} onChange={e=>{setQuery(e.target.value);setSelectedId('');}} placeholder="Buscar por código, nombre o categoría…" className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-md text-sm focus:outline-none focus:border-[#12304a]"/>{query.trim()&&<div className="mt-1 max-h-56 overflow-y-auto border border-slate-200 rounded-md bg-white">{filtered.map(p=><button type="button" key={p.id} onClick={()=>{setSelectedId(p.id);setQuery(p.codigo+' · '+p.descripcion);}} className="w-full text-left px-3 py-2 hover:bg-slate-50 border-b last:border-b-0 border-slate-100"><span className="block text-xs font-semibold text-slate-900">{p.descripcion}</span><span className="block text-[11px] text-slate-500">{p.codigo||'Sin código'} · {p.categoria}</span></button>)}{filtered.length===0&&<p className="p-3 text-xs text-slate-500">No se encontraron productos.</p>}</div>}</div>
   {!selected&&<div className="py-7 text-center text-sm text-slate-500"><Package className="w-8 h-8 mx-auto mb-2 text-slate-300"/>{products.length?'Busca y selecciona un producto para consultar su tarjeta Kardex.':'Aún no hay productos en el inventario.'}</div>}
  </section>
  {error&&<div role="alert" className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm">{error}</div>}
  {selected&&<>
   <section className="bg-white border border-slate-200 p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[11px] uppercase tracking-wide text-slate-500">Tarjeta Kardex</p><h2 className="text-lg font-bold text-slate-950">{selected.descripcion}</h2><p className="text-xs text-slate-500">{selected.codigo||'Sin código'} · {selected.categoria}</p></div><span className="px-2.5 py-1 rounded bg-slate-100 text-xs font-semibold text-slate-700">{movements.length} movimientos</span></div>
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
     <div className="p-3 bg-slate-50 rounded"><p className="text-[10px] text-slate-500">Existencia actual</p><p className="text-lg font-bold tabular-nums">{formatUnitsVE(selected.stock)}</p></div>
     <div className="p-3 bg-slate-50 rounded"><p className="text-[10px] text-slate-500">Costo actual</p><p className="text-lg font-bold tabular-nums">{formatNumberVE(selected.costoUnit)}</p></div>
     <div className="p-3 bg-slate-50 rounded"><p className="text-[10px] text-slate-500">CPP</p><p className="text-lg font-bold tabular-nums">{formatNumberVE(selected.cpp)}</p></div>
     <div className="p-3 bg-slate-50 rounded"><p className="text-[10px] text-slate-500">Saldo Kardex</p><p className="text-lg font-bold tabular-nums">{balance===null?'Sin apertura':formatUnitsVE(balance)}</p></div>
    </div>
    {baseline&&<p className="mt-3 text-[11px] text-slate-500">Apertura: {baseline.start_date} · {formatUnitsVE(baseline.opening_quantity)} unidades · Costo {formatNumberVE(baseline.unit_cost)}</p>}
    {!baseline&&<p className="mt-3 text-xs text-amber-700">Este producto aún no tiene apertura registrada en Kardex. Registra su existencia inicial desde Planilla Oficial.</p>}
   </section>
   <section className="bg-white border border-slate-200 p-4">
    <h3 className="font-bold text-sm mb-3">Movimientos del producto</h3>
    <div className="overflow-x-auto"><table className="min-w-full text-xs"><thead><tr className="bg-slate-100 text-left"><th className="p-2">Fecha</th><th className="p-2">Tipo</th><th className="p-2 text-right">Entrada</th><th className="p-2 text-right">Salida</th><th className="p-2 text-right">Costo unit.</th><th className="p-2">Documento / detalle</th></tr></thead><tbody>
     {baseline&&<tr className="border-t bg-slate-50"><td className="p-2 whitespace-nowrap">{baseline.start_date}</td><td className="p-2 font-semibold">Existencia inicial</td><td className="p-2 text-right">{formatUnitsVE(baseline.opening_quantity)}</td><td className="p-2 text-right">—</td><td className="p-2 text-right">{formatNumberVE(baseline.unit_cost)}</td><td className="p-2">{baseline.note||'Apertura'}</td></tr>}
     {movements.map(m=><tr key={m.id} className="border-t"><td className="p-2 whitespace-nowrap">{m.movement_date}</td><td className="p-2">{movementLabel(m)}</td><td className="p-2 text-right">{signed(m)>0?formatUnitsVE(m.quantity):'—'}</td><td className="p-2 text-right">{signed(m)<0?formatUnitsVE(m.quantity):'—'}</td><td className="p-2 text-right">{formatNumberVE(m.unit_cost)}</td><td className="p-2">{m.note||'—'}</td></tr>)}
     {!baseline&&movements.length===0&&<tr><td colSpan={6} className="p-6 text-center text-slate-500">Sin movimientos registrados.</td></tr>}
    </tbody></table></div>
   </section>
  </>}
 </div>;
};
