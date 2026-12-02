import React, { useEffect, useMemo, useState } from 'react';
import { Check, Edit3, Plus, Search, Trash2, UploadCloud, X, ClipboardCheck } from 'lucide-react';
import { InventoryImportModal, ImportedInventoryRow } from './InventoryImportModal';
import { CostBasis, InventoryProduct, ProductCategory } from '../types/planilla';
import { formatNumberVE, formatUnitsVE, parseFlexibleNumber, round2 } from '../utils/calculations';

interface Props {
 products:InventoryProduct[];
 costBasis:CostBasis;
 onCostBasisChange:(basis:CostBasis)=>void;
 onAddProduct:(product:Omit<InventoryProduct,'id'|'updatedAt'|'cpp'|'entradas'>)=>void;
 onUpdateProduct:(id:string,patch:Partial<InventoryProduct>)=>void;
 onDeleteProduct:(id:string)=>void;
}
const localISODate=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};

export const InventoryModuleView:React.FC<Props>=({products,costBasis,onCostBasisChange,onAddProduct,onUpdateProduct,onDeleteProduct})=>{
 const [search,setSearch]=useState('');
 const [category,setCategory]=useState('Todas');
 const [showForm,setShowForm]=useState(false);
 const [editingId,setEditingId]=useState<string|null>(null);
 const [showImport,setShowImport]=useState(false);
 const [code,setCode]=useState(''),[description,setDescription]=useState(''),[productCategory,setProductCategory]=useState<ProductCategory>('General'),[salePrice,setSalePrice]=useState('0'),[formError,setFormError]=useState('');
 const [selectedIds,setSelectedIds]=useState<string[]>([]);
 const [baselineIds,setBaselineIds]=useState<Set<string>>(new Set());
 const [openingDate,setOpeningDate]=useState(localISODate);
 const [openingBusy,setOpeningBusy]=useState(false);
 const [openingMessage,setOpeningMessage]=useState('');
 const [openingError,setOpeningError]=useState('');
 useEffect(()=>{let active=true;window.planillaDesktop?.ledgerList().then(data=>{if(active)setBaselineIds(new Set((data?.baselines||[]).map(row=>row.product_id)));}).catch(()=>{});return()=>{active=false;};},[]);
 const categories=useMemo(()=>Array.from(new Set(products.map(p=>p.categoria.trim()).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'es')),[products]);
 const filtered=useMemo(()=>{const q=search.trim().toLocaleLowerCase('es');return products.filter(p=>(category==='Todas'||p.categoria===category)&&(!q||[p.codigo,p.descripcion,p.categoria].some(v=>v.toLocaleLowerCase('es').includes(q))));},[products,search,category]);
 const eligibleFiltered=filtered.filter(p=>Number(p.stock)>0&&!baselineIds.has(p.id));
 const selectedEligible=selectedIds.filter(id=>products.some(p=>p.id===id&&Number(p.stock)>0&&!baselineIds.has(p.id)));
 const allVisibleSelected=eligibleFiltered.length>0&&eligibleFiltered.every(p=>selectedIds.includes(p.id));
 const toggleProduct=(id:string,checked:boolean)=>setSelectedIds(prev=>checked?[...new Set([...prev,id])]:prev.filter(value=>value!==id));
 const toggleVisible=(checked:boolean)=>setSelectedIds(prev=>checked?[...new Set([...prev,...eligibleFiltered.map(p=>p.id)])]:prev.filter(id=>!eligibleFiltered.some(p=>p.id===id)));
 const reset=()=>{setCode('');setDescription('');setProductCategory('General');setSalePrice('0');setFormError('');setEditingId(null);setShowForm(false);};
 const openNew=()=>{reset();setShowForm(true);};
 const openEdit=(p:InventoryProduct)=>{setEditingId(p.id);setCode(p.codigo);setDescription(p.descripcion);setProductCategory(p.categoria);setSalePrice(String(p.precioVenta));setFormError('');setShowForm(true);};
 const save=(e:React.FormEvent)=>{e.preventDefault();setFormError('');if(!description.trim()){setFormError('Indica el nombre o descripción del producto.');return;}const price=parseFlexibleNumber(salePrice);if(price===null||price<0){setFormError('Indica un precio de venta válido.');return;}let nextCode=code.trim();if(!nextCode)nextCode='ART-'+String(products.length+1).padStart(4,'0');if(products.some(p=>p.id!==editingId&&p.codigo.trim().toLowerCase()===nextCode.toLowerCase())){setFormError('Ese código ya está registrado.');return;}if(editingId){onUpdateProduct(editingId,{codigo:nextCode,descripcion:description.trim(),categoria:productCategory.trim()||'General',precioVenta:round2(price)});}else{onAddProduct({codigo:nextCode,descripcion:description.trim(),categoria:productCategory.trim()||'General',stock:0,costoUnit:0,precioVenta:round2(price)});}reset();};
 const applyBulkOpening=async()=>{
  if(!window.planillaDesktop){setOpeningError('Backend SQLite local no disponible.');return;}
  if(!selectedEligible.length){setOpeningError('Selecciona al menos un producto con existencia y sin apertura previa.');return;}
  if(!window.confirm('¿Registrar '+selectedEligible.length+' producto(s) como EXISTENCIA INICIAL? Se guardará una apertura en SQLite y no podrá repetirse para esos productos.'))return;
  setOpeningBusy(true);setOpeningError('');setOpeningMessage('');
  try{
   const result=await window.planillaDesktop.inventoryBulkOpening({productIds:selectedEligible,date:openingDate,costBasis,batchId:typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():'bulk-'+Date.now(),note:'Existencia inicial cargada en bloque desde Inventario POS'});
   setBaselineIds(prev=>new Set([...prev,...result.productIds]));
   setSelectedIds([]);
   setOpeningMessage(result.createdCount+' producto(s) registrados como existencia inicial. Actualizando planilla y Kardex…');
   window.setTimeout(()=>window.location.reload(),900);
  }catch(error){setOpeningError(error instanceof Error?error.message:'No se pudo registrar la existencia inicial masiva.');}
  finally{setOpeningBusy(false);}
 };
 return <div className="space-y-4">
  <section className="bg-white border border-slate-200 p-4 sm:p-5">
   <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-xl font-bold text-slate-950">Inventario de productos</h1><p className="text-sm text-slate-600 mt-1">Administra el catálogo y registra la apertura de las existencias actuales en bloque.</p></div><div className="flex gap-2"><button type="button" onClick={()=>setShowImport(true)} className="inline-flex items-center gap-2 px-3 py-2 border border-slate-300 rounded text-xs font-semibold hover:bg-slate-50"><UploadCloud className="w-4 h-4"/>Importar</button><button type="button" onClick={openNew} className="inline-flex items-center gap-2 px-3 py-2 bg-[#12304a] text-white rounded text-xs font-semibold"><Plus className="w-4 h-4"/>Nuevo producto</button></div></div>
   <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 mt-4"><div className="sm:col-span-8 relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar por código, descripción o categoría…" className="w-full pl-9 pr-3 py-2 border rounded text-sm"/></div><div className="sm:col-span-4"><select value={category} onChange={e=>setCategory(e.target.value)} className="w-full px-3 py-2 border rounded text-sm"><option>Todas</option>{categories.map(c=><option key={c}>{c}</option>)}</select></div></div>
  </section>
  {showForm&&<form onSubmit={save} className="bg-white border border-slate-200 p-4 space-y-3"><div className="flex justify-between items-center"><h2 className="font-bold text-sm">{editingId?'Editar producto':'Crear producto'}</h2><button type="button" onClick={reset} aria-label="Cerrar" className="p-1 text-slate-500"><X className="w-4 h-4"/></button></div><div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"><label className="text-xs font-semibold">Código<input value={code} onChange={e=>setCode(e.target.value)} placeholder="Código / SKU" className="mt-1 w-full border rounded px-2 py-2 font-normal"/></label><label className="text-xs font-semibold sm:col-span-1 lg:col-span-2">Descripción<input value={description} onChange={e=>setDescription(e.target.value)} placeholder="Nombre del producto" className="mt-1 w-full border rounded px-2 py-2 font-normal"/></label><label className="text-xs font-semibold">Categoría<input value={productCategory} onChange={e=>setProductCategory(e.target.value)} placeholder="General" className="mt-1 w-full border rounded px-2 py-2 font-normal"/></label><label className="text-xs font-semibold">Precio de venta<input value={salePrice} onChange={e=>setSalePrice(e.target.value)} inputMode="decimal" className="mt-1 w-full border rounded px-2 py-2 font-normal"/></label></div><p className="text-[11px] text-slate-500">El stock y el costo inicial se registran mediante Existencia Inicial.</p>{formError&&<p role="alert" className="text-xs text-red-700">{formError}</p>}<div className="flex justify-end gap-2"><button type="button" onClick={reset} className="px-3 py-2 border rounded text-xs">Cancelar</button><button type="submit" className="inline-flex items-center gap-2 px-4 py-2 bg-[#12304a] text-white rounded text-xs font-semibold"><Check className="w-4 h-4"/>Guardar producto</button></div></form>}
  <section className="bg-white border border-slate-200 overflow-hidden">
   <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b"><div><h2 className="font-bold text-sm">Catálogo de productos</h2><p className="text-[11px] text-slate-500">{filtered.length} de {products.length} productos · {baselineIds.size} con apertura registrada</p></div><div className="flex items-center gap-1 rounded bg-slate-100 p-1"><button type="button" onClick={()=>onCostBasisChange('precio_costo')} className={`px-2.5 py-1.5 text-[11px] rounded ${costBasis==='precio_costo'?'bg-white font-bold shadow-sm':'text-slate-600'}`}>Precio de costo</button><button type="button" onClick={()=>onCostBasisChange('cpp')} className={`px-2.5 py-1.5 text-[11px] rounded ${costBasis==='cpp'?'bg-white font-bold shadow-sm':'text-slate-600'}`}>CPP</button></div></div>
   <div className="m-4 border border-sky-200 bg-sky-50 p-3 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><ClipboardCheck className="w-4 h-4"/>Carga masiva de EXISTENCIA INICIAL</h3><p className="text-xs text-slate-600 mt-1">Selecciona los productos; se tomará su existencia y costo actuales sin modificar su ficha de inventario.</p></div><span className="text-xs font-semibold text-slate-700">{selectedEligible.length} seleccionados</span></div>
    <div className="flex flex-wrap items-end gap-3"><label className="text-xs font-semibold text-slate-700">Fecha de apertura<input type="date" value={openingDate} max={localISODate()} onChange={e=>setOpeningDate(e.target.value)} className="block mt-1 border border-slate-300 rounded px-2 py-2 bg-white"/></label><div className="text-xs text-slate-600">Costo a registrar: <strong>{costBasis==='cpp'?'CPP':'Precio de costo'}</strong></div><button type="button" onClick={()=>void applyBulkOpening()} disabled={openingBusy||!selectedEligible.length||!openingDate} className="inline-flex items-center gap-2 px-4 py-2 bg-[#12304a] text-white rounded text-xs font-semibold disabled:opacity-50"><ClipboardCheck className="w-4 h-4"/>{openingBusy?'Registrando…':'Cargar en sistema como EXISTENCIA INICIAL'}</button></div>
    {openingError&&<p role="alert" className="text-xs text-red-700">{openingError}</p>}{openingMessage&&<p role="status" className="text-xs font-semibold text-emerald-800">{openingMessage}</p>}
   </div>
   <div className="overflow-x-auto"><table className="min-w-full text-xs"><thead><tr className="bg-slate-50 text-left"><th className="p-3"><input type="checkbox" aria-label="Seleccionar todos los productos visibles elegibles" checked={allVisibleSelected} disabled={!eligibleFiltered.length} onChange={e=>toggleVisible(e.target.checked)} /></th><th className="p-3">Código</th><th className="p-3">Producto</th><th className="p-3">Categoría</th><th className="p-3 text-right">Existencia</th><th className="p-3 text-right">Costo</th><th className="p-3 text-right">CPP</th><th className="p-3 text-right">Precio venta</th><th className="p-3">Apertura</th><th className="p-3 text-right">Acciones</th></tr></thead><tbody>{filtered.map(p=>{const opened=baselineIds.has(p.id),eligible=Number(p.stock)>0&&!opened;return <tr key={p.id} className="border-t hover:bg-slate-50"><td className="p-3"><input type="checkbox" aria-label={`Seleccionar ${p.descripcion} para existencia inicial`} checked={selectedIds.includes(p.id)} disabled={!eligible||openingBusy} onChange={e=>toggleProduct(p.id,e.target.checked)}/></td><td className="p-3 font-mono">{p.codigo||'—'}</td><td className="p-3 font-semibold">{p.descripcion}</td><td className="p-3">{p.categoria}</td><td className={`p-3 text-right font-mono ${p.stock<=0?'text-red-700':''}`}>{formatUnitsVE(p.stock)}</td><td className="p-3 text-right font-mono">{formatNumberVE(p.costoUnit)}</td><td className="p-3 text-right font-mono">{formatNumberVE(p.cpp)}</td><td className="p-3 text-right font-mono">{formatNumberVE(p.precioVenta)}</td><td className="p-3">{opened?<span className="text-emerald-700 font-semibold">Registrada</span>:Number(p.stock)>0?<span className="text-amber-700">Pendiente</span>:<span className="text-slate-400">Sin stock</span>}</td><td className="p-3 text-right whitespace-nowrap"><button type="button" onClick={()=>openEdit(p)} aria-label={`Editar ${p.descripcion}`} className="p-1.5 text-slate-600 hover:text-slate-950"><Edit3 className="w-4 h-4"/></button><button type="button" onClick={()=>{if(window.confirm('¿Eliminar '+p.descripcion+' del catálogo?'))onDeleteProduct(p.id);}} disabled={baselineIds.has(p.id)} title={baselineIds.has(p.id)?'No se puede eliminar: el producto tiene historial Kardex.':'Eliminar producto'} aria-label={`Eliminar ${p.descripcion}`} className="p-1.5 text-slate-600 hover:text-red-700 disabled:opacity-30 disabled:cursor-not-allowed"><Trash2 className="w-4 h-4"/></button></td></tr>})}{!filtered.length&&<tr><td colSpan={10} className="p-8 text-center text-slate-500">No hay productos que coincidan con la búsqueda.</td></tr>}</tbody></table></div>
  </section>
  {showImport&&<InventoryImportModal products={products} onClose={()=>setShowImport(false)} onImport={(rows:ImportedInventoryRow[])=>{rows.forEach(row=>onAddProduct(row));setShowImport(false);}}/>}
 </div>;
};
