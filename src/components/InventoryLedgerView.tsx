import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { InventoryProduct } from '../types/planilla';
import { formatNumberVE } from '../utils/calculations';
import { calculateInventoryLedgerBalance, inventoryLedgerSignedQuantity } from '../utils/inventoryLedger';

type LedgerType = 'receipt' | 'sale' | 'consumption' | 'withdrawal' | 'adjustment_in' | 'adjustment_out';
type Baseline = { product_id:string; product_code:string; product_description:string; start_date:string; opening_quantity:number; unit_cost:number; note:string; created_at:string; updated_at:string };
type Movement = { id:string; product_id:string; movement_date:string; movement_type:LedgerType; quantity:number; unit_cost:number; note:string; source_document:string; created_at:string };
type LedgerData = { baselines:Baseline[]; movements:Movement[] };
const movementLabels:Record<LedgerType,string>={receipt:'Entrada',sale:'Salida / venta',consumption:'Autoconsumo',withdrawal:'Retiro',adjustment_in:'Ajuste positivo',adjustment_out:'Ajuste negativo'};
const signed=inventoryLedgerSignedQuantity;
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const uid=()=>typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():`mov-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;

export const InventoryLedgerView:React.FC<{products:InventoryProduct[];onMovementApplied:(productId:string,type:LedgerType,quantity:number,cost:number,date:string,note?:string)=>void}> = ({products,onMovementApplied})=>{
 const [data,setData]=useState<LedgerData>({baselines:[],movements:[]});
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[feedback,setFeedback]=useState(''),[savingMovement,setSavingMovement]=useState(false),[savingBaseline,setSavingBaseline]=useState(false);
 const [productId,setProductId]=useState(products[0]?.id||''),[baselineDate,setBaselineDate]=useState(today()),[date,setDate]=useState(today()),[quantity,setQuantity]=useState(''),[unitCost,setUnitCost]=useState('0'),[note,setNote]=useState(''),[source,setSource]=useState(''),[type,setType]=useState<LedgerType>('receipt');
 const load=useCallback(async()=>{setLoading(true);setError('');try{const result=await window.planillaDesktop?.ledgerList();if(!result)throw new Error('Servicio SQLite local no disponible');setData(result);}catch(e){setError(e instanceof Error?e.message:'Error leyendo Kardex');}finally{setLoading(false);}},[]);
 useEffect(()=>{void load();},[load]);
 const baselineIds=new Set(data.baselines.map(b=>b.product_id));
 const balances=useMemo(()=>data.baselines.map(b=>{const moves=data.movements.filter(m=>m.product_id===b.product_id&&m.movement_date>=b.start_date);return {...b,balance:calculateInventoryLedgerBalance(b,data.movements,today()),movementCount:moves.length};}),[data]);
 const selected=products.find(p=>p.id===productId);
 const baselineForSelected=data.baselines.find(b=>b.product_id===productId);
 const registerBaseline=async()=>{if(!selected||savingBaseline)return;setError('');setSavingBaseline(true);const stock=selected.stock;try{await window.planillaDesktop?.ledgerSetBaseline({productId:selected.id,code:selected.codigo,description:selected.descripcion,date:baselineDate,quantity:stock,unitCost:selected.cpp||selected.costoUnit,note:note.trim()||'Punto de partida conciliado manualmente contra Inventario POS'});setFeedback('Apertura registrada. No se importó ni inventó historial anterior.');await load();}catch(e){setError(e instanceof Error?e.message:'No se pudo guardar apertura.');}finally{setSavingBaseline(false);}};
 const saveMovement=async(e:React.FormEvent)=>{e.preventDefault();if(savingMovement)return;setError('');const q=Number(quantity.replace(',','.')),cost=Number(unitCost.replace(',','.'));if(!baselineForSelected){setError('Registre primero la apertura conciliada para este artículo.');return;}if(!Number.isFinite(q)||q<=0||!Number.isFinite(cost)||cost<0){setError('Cantidad mayor que cero y costo válido requerido.');return;}setSavingMovement(true);try{await window.planillaDesktop?.ledgerAddMovement({id:uid(),productId,date,type,quantity:q,unitCost:cost,note,sourceDocument:source});setFeedback('Movimiento registrado en SQLite.');onMovementApplied(productId,type,q,cost,date,note);setQuantity('');setNote('');setSource('');await load();}catch(e){setError(e instanceof Error?e.message:'No se pudo registrar movimiento.');}finally{setSavingMovement(false);}};
 return <div className="space-y-4">
  <section className="bg-white border border-slate-200 p-4 sm:p-5">
   <h1 className="text-xl font-bold text-slate-900">Kardex cronológico · SQLite</h1>
   <p className="text-sm text-slate-600 mt-1">Registro persistente de aperturas conciliadas y movimientos fechados. Los balances se reconstruyen desde la apertura y los movimientos, no desde snapshots.</p>
   <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 p-2 mt-3">Las existencias actuales del POS no se migran automáticamente. Cada artículo requiere una apertura conciliada explícitamente; esto evita inventar historia o duplicar stock.</p>
  </section>
  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
   <section className="bg-white border border-slate-200 p-4 space-y-3">
    <h2 className="font-bold text-sm">Conciliar existencia inicial</h2>
    <label className="block text-xs font-semibold">Artículo</label><select value={productId} onChange={e=>setProductId(e.target.value)} className="w-full border border-slate-300 rounded p-2 text-sm"><option value="">Seleccione</option>{products.map(p=><option key={p.id} value={p.id}>{p.codigo} · {p.descripcion} (POS: {formatNumberVE(p.stock)})</option>)}</select>
    {selected&&<div className="text-xs text-slate-600">Stock POS: <b>{formatNumberVE(selected.stock)}</b> · CPP: <b>{formatNumberVE(selected.cpp)}</b></div>}
    <label className="block text-xs font-semibold">Fecha de apertura del Kardex (punto de conciliación)</label><input type="date" value={baselineDate} disabled className="w-full border border-slate-300 rounded p-2 text-sm bg-slate-100"/>
    <label className="block text-xs font-semibold">Nota de conciliación</label><input value={note} onChange={e=>setNote(e.target.value)} placeholder="Conteo físico / referencia" className="w-full border border-slate-300 rounded p-2 text-sm"/>
    {baselineForSelected?<p className="text-xs text-emerald-700">Este artículo ya tiene apertura registrada desde {baselineForSelected.start_date}. Para corregir saldo, use un ajuste de movimiento.</p>:<button type="button" disabled={!selected} onClick={()=>void registerBaseline()} disabled={savingBaseline||!selected} className="px-4 py-2 bg-[#12304a] text-white text-sm rounded disabled:opacity-50">{savingBaseline?'Guardando apertura…':'Registrar apertura usando stock POS conciliado'</button>}
   </section>
   <section className="bg-white border border-slate-200 p-4 space-y-3">
    <h2 className="font-bold text-sm">Registrar movimiento</h2>
    <form onSubmit={saveMovement} className="space-y-2">
     <label className="block text-xs font-semibold">Artículo</label><select value={productId} onChange={e=>setProductId(e.target.value)} className="w-full border border-slate-300 rounded p-2 text-sm"><option value="">Seleccione</option>{products.map(p=><option key={p.id} value={p.id}>{p.codigo} · {p.descripcion}</option>)}</select>
     <div className="grid grid-cols-2 gap-2"><div><label className="block text-xs font-semibold">Fecha</label><input type="date" max={today()} value={date} onChange={e=>setDate(e.target.value)} className="w-full border rounded p-2 text-sm"/></div><div><label className="block text-xs font-semibold">Tipo</label><select value={type} onChange={e=>setType(e.target.value as LedgerType)} className="w-full border rounded p-2 text-sm">{Object.entries(movementLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div></div>
     <div className="grid grid-cols-2 gap-2"><div><label className="block text-xs font-semibold">Cantidad</label><input value={quantity} onChange={e=>setQuantity(e.target.value)} inputMode="decimal" placeholder="0" className="w-full border rounded p-2 text-sm"/></div><div><label className="block text-xs font-semibold">Costo unitario</label><input value={unitCost} onChange={e=>setUnitCost(e.target.value)} inputMode="decimal" className="w-full border rounded p-2 text-sm"/></div></div>
     <label className="block text-xs font-semibold">Documento / referencia</label><input value={source} onChange={e=>setSource(e.target.value)} placeholder="Factura, comprobante, referencia" className="w-full border rounded p-2 text-sm"/>
     <label className="block text-xs font-semibold">Detalle</label><input value={note} onChange={e=>setNote(e.target.value)} placeholder="Observaciones del movimiento" className="w-full border rounded p-2 text-sm"/>
     <button type="submit" disabled={savingMovement} className="px-4 py-2 bg-[#12304a] text-white text-sm rounded disabled:opacity-50 disabled:cursor-not-allowed">{savingMovement?'Guardando…':'Guardar movimiento'}</button>
    </form>
   </section>
  </div>
  {error&&<div role="alert" className="p-3 border border-red-200 bg-red-50 text-red-800 text-sm">{error}</div>}
  {feedback&&<div role="status" className="p-3 border border-emerald-200 bg-emerald-50 text-emerald-800 text-sm">{feedback}</div>}
  <section className="bg-white border border-slate-200 p-4">
   <div className="flex items-center justify-between gap-3"><h2 className="font-bold text-sm">Saldo reconstruido por artículo</h2><button type="button" onClick={()=>void load()} className="text-xs px-3 py-1.5 border rounded">Actualizar</button></div>
   {loading?<p className="text-sm text-slate-500 py-4">Leyendo ledger SQLite…</p>:<div className="overflow-x-auto mt-3"><table className="min-w-full text-xs"><thead><tr className="bg-slate-100 text-left"><th className="p-2">Código</th><th className="p-2">Artículo</th><th className="p-2">Apertura</th><th className="p-2">Mov.</th><th className="p-2">Saldo Kardex</th><th className="p-2">POS actual</th><th className="p-2">Conciliación</th></tr></thead><tbody>{balances.map(b=>{const pos=products.find(p=>p.id===b.product_id)?.stock;return <tr key={b.product_id} className="border-t"><td className="p-2">{b.product_code}</td><td className="p-2">{b.product_description}</td><td className="p-2">{formatNumberVE(b.opening_quantity)}</td><td className="p-2">{b.movementCount}</td><td className="p-2 font-semibold">{formatNumberVE(b.balance)}</td><td className="p-2">{pos===undefined?'—':formatNumberVE(pos)}</td><td className="p-2">{pos===undefined?'Sin producto POS':Math.abs(pos-b.balance)<0.00001?'Conciliado':`Diferencia (${pos-b.balance>0?'+':''}${formatNumberVE(pos-b.balance)})`}</td></tr>})}</tbody></table>{balances.length===0&&<p className="text-sm text-slate-500 py-4">Aún no se han registrado aperturas.</p>}</div>}
  </section>
  <section className="bg-white border border-slate-200 p-4"><h2 className="font-bold text-sm mb-3">Movimientos registrados</h2><div className="overflow-x-auto"><table className="min-w-full text-xs"><thead><tr className="bg-slate-100 text-left"><th className="p-2">Fecha</th><th className="p-2">Artículo</th><th className="p-2">Tipo</th><th className="p-2">Cant.</th><th className="p-2">Saldo +/-</th><th className="p-2">Documento</th><th className="p-2">Detalle</th></tr></thead><tbody>{data.movements.map(m=><tr key={m.id} className="border-t"><td className="p-2 whitespace-nowrap">{m.movement_date}</td><td className="p-2">{data.baselines.find(b=>b.product_id===m.product_id)?.product_description||m.product_id}</td><td className="p-2">{movementLabels[m.movement_type]}</td><td className="p-2">{formatNumberVE(m.quantity)}</td><td className="p-2">{signed(m)>0?'+':''}{formatNumberVE(signed(m))}</td><td className="p-2">{m.source_document}</td><td className="p-2">{m.note}</td></tr>)}</tbody></table>{data.movements.length===0&&<p className="text-sm text-slate-500 py-4">Sin movimientos.</p>}</div></section>
 </div>;
};
