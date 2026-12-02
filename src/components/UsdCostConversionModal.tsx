import React, { useState } from 'react';
import { ArrowRightLeft, X } from 'lucide-react';
import { InventoryProduct } from '../types/planilla';
import { formatNumberVE } from '../utils/calculations';

interface Props {
  products: InventoryProduct[];
  onConfirm: (items: Array<{ productId: string; rate: number; date: string }>) => Promise<void>;
  onClose: () => void;
}
const today = () => { const d = new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
export const UsdCostConversionModal: React.FC<Props> = ({ products, onConfirm, onClose }) => {
  const [rates,setRates]=useState<Record<string,string>>({});
  const [dates,setDates]=useState<Record<string,string>>(()=>Object.fromEntries(products.map(p=>[p.id,today()])));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const apply=async()=>{
    const items=products.map(p=>({productId:p.id,rate:Number(String(rates[p.id]||'').replace(',','.')),date:dates[p.id]||''}));
    if(items.some(x=>!Number.isFinite(x.rate)||x.rate<=0||!/^\\d{4}-\\d{2}-\\d{2}$/.test(x.date)||x.date>today())){setError('Cada producto requiere una tasa Bs/USD mayor que cero y una fecha válida no futura.');return;}
    if(!window.confirm('¿Convertir los costos USD de '+items.length+' producto(s) a bolívares? La operación guarda la tasa y fecha individual y conserva el costo USD original.'))return;
    setBusy(true);setError('');
    try{await onConfirm(items);onClose();}catch(e){setError(e instanceof Error?e.message:'No se pudo completar la conversión.');}finally{setBusy(false);}
  };
  return <div className="fixed inset-0 z-[110] bg-black/50 flex items-center justify-center p-3"><section className="bg-white w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-xl shadow-2xl">
    <header className="p-4 border-b flex items-center justify-between"><div><h2 className="font-bold text-base text-slate-900">Conversión individual de costos USD a Bs</h2><p className="text-xs text-slate-600 mt-1">Cada producto usa su propia tasa y fecha. USD × tasa = costo unitario en bolívares.</p></div><button type="button" onClick={onClose} aria-label="Cerrar conversión" className="p-2"><X className="w-4 h-4"/></button></header>
    <div className="p-4 space-y-3"><p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded p-3"><b>Importante:</b> usa esta acción solo para costos importados en USD. Si el costo ya estaba en Bs, no lo incluyas ni ejecutes esta conversión. La tasa y fecha quedan guardadas como referencia histórica.</p>
      <div className="overflow-x-auto"><table className="min-w-full text-xs"><thead><tr className="bg-slate-100 text-left"><th className="p-2">Producto</th><th className="p-2 text-right">Costo original USD</th><th className="p-2">Tasa Bs/USD</th><th className="p-2">Fecha de tasa</th><th className="p-2 text-right">Costo resultante Bs</th></tr></thead><tbody>{products.map(p=>{const rate=Number(String(rates[p.id]||'').replace(',','.'));const result=Number.isFinite(rate)&&rate>0?Math.round(((p.costoUsdOriginal??0)*rate+Number.EPSILON)*100)/100:null;return <tr key={p.id} className="border-t"><td className="p-2"><b>{p.descripcion}</b><span className="block text-slate-500">{p.codigo}</span></td><td className="p-2 text-right font-mono">$ {formatNumberVE(p.costoUsdOriginal??0)}</td><td className="p-2"><input value={rates[p.id]||''} onChange={e=>setRates(v=>({...v,[p.id]:e.target.value}))} inputMode="decimal" placeholder="Ej. 450,00" className="w-28 border rounded px-2 py-1.5"/></td><td className="p-2"><input type="date" max={today()} value={dates[p.id]||today()} onChange={e=>setDates(v=>({...v,[p.id]:e.target.value}))} className="border rounded px-2 py-1.5"/></td><td className="p-2 text-right font-mono font-semibold">{result===null?'—':'Bs '+formatNumberVE(result)}</td></tr>})}</tbody></table></div>
      {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
    </div><footer className="p-4 border-t bg-slate-50 flex justify-end gap-2"><button type="button" onClick={onClose} className="px-3 py-2 border rounded text-xs">Cancelar</button><button type="button" onClick={()=>void apply()} disabled={busy||!products.length} title="Guarda los costos en Bs en SQLite y conserva el costo USD original, la tasa y la fecha." className="inline-flex items-center gap-2 px-4 py-2 bg-[#12304a] text-white rounded text-xs font-semibold disabled:opacity-50"><ArrowRightLeft className="w-4 h-4"/>{busy?'Convirtiendo…':'Confirmar conversión a Bs'}</button></footer>
  </section></div>;
};
