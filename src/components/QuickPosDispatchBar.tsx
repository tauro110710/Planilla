import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, Search, Package } from 'lucide-react';
import { CostBasis, InventoryProduct, PlanillaSectionKey } from '../types/planilla';
import { formatNumberVE, formatUnitsVE, parseFlexibleNumber, round2 } from '../utils/calculations';
import { DispatchLineRequest, getProductCostByBasis } from '../utils/inventoryDispatch';

interface Props {
  products: InventoryProduct[];
  costBasis: CostBasis;
  onQuickDispatch: (item: DispatchLineRequest) => Promise<void>;
  onOpenInventoryModule: () => void;
}
const operationOptions: Array<{ value: string; label: string; section: PlanillaSectionKey }> = [{value:'opening',label:'Existencia inicial',section:'existenciaInicial'},{value:'purchase',label:'Compra del proveedor',section:'entradas'},{value:'return',label:'Devolución de mercancía',section:'entradas'},{value:'supplier_delivery',label:'Nota de entrega del proveedor',section:'entradas'},{value:'sale',label:'Venta',section:'salidas'},{value:'consumption',label:'Autoconsumo',section:'autoconsumo'},{value:'donation',label:'Donación',section:'retiros'},{value:'collaboration',label:'Colaboración',section:'retiros'},{value:'withdrawal',label:'Retiro',section:'retiros'},{value:'shrinkage',label:'Merma',section:'salidas'},{value:'loss',label:'Pérdida',section:'retiros'},{value:'theft',label:'Robo',section:'retiros'},{value:'adjustment_in',label:'Ajuste positivo (+)',section:'entradas'},{value:'adjustment_out',label:'Ajuste negativo (-)',section:'salidas'}];
const outgoing = (section: PlanillaSectionKey) => ['salidas', 'autoconsumo', 'retiros'].includes(section);
const todayISO = () => {
  const date = new Date();
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
};

export const QuickPosDispatchBar: React.FC<Props> = ({ products, costBasis, onQuickDispatch, onOpenInventoryModule }) => {
  const [baselineIds, setBaselineIds] = useState<string[]>([]);
  const savingRef = useRef(false);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [operationKind, setOperationKind] = useState('sale');
  const [section, setSection] = useState<PlanillaSectionKey>('salidas');
  const [reason, setReason] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [purchaseCost, setPurchaseCost] = useState('');
  const [purchaseUsd, setPurchaseUsd] = useState('');
  const [purchaseRate, setPurchaseRate] = useState('');
  const [purchaseRateDate, setPurchaseRateDate] = useState(todayISO);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [operationId, setOperationId] = useState('');
  const selected = products.find(p => p.id === selectedId) || null;
  const hasOpening = selected ? baselineIds.includes(selected.id) : false;
  useEffect(() => {
    void window.planillaDesktop?.ledgerList().then(result => setBaselineIds(result.baselines.map(b => b.product_id))).catch(() => {});
  }, []);
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('es');
    const available = products.filter(p => !p.conversionPendiente && p.costoMoneda !== 'USD');
    if (!q) return available.slice(0, 20);
    return available.filter(p => [p.codigo, p.descripcion, p.categoria].some(v => v.toLocaleLowerCase('es').includes(q))).slice(0, 20);
  }, [products, query]);
  const currentCost = selected ? getProductCostByBasis(selected, costBasis) : 0;
  const qty = parseFlexibleNumber(quantity) || 0;
  const usdValue = parseFlexibleNumber(purchaseUsd);
  const rateValue = parseFlexibleNumber(purchaseRate);
  const usesUsdPurchase = section === 'entradas' && purchaseUsd.trim() !== '';
  const convertedBs = usesUsdPurchase && usdValue !== null && usdValue > 0 && rateValue !== null && rateValue > 0
    ? round2(usdValue * rateValue)
    : null;
  const directBs = parseFlexibleNumber(purchaseCost);
  const cost = section === 'existenciaInicial'
    ? (hasOpening ? currentCost : directBs)
    : section === 'entradas'
      ? (usesUsdPurchase ? convertedBs : (directBs !== null ? directBs : (selected?.costoUnit ?? currentCost)))
      : currentCost;
  const parsedRateDate = new Date(purchaseRateDate + 'T00:00:00.000Z');
  const rateDateValid = /^\d{4}-\d{2}-\d{2}$/.test(purchaseRateDate) && purchaseRateDate <= todayISO() &&
    Number.isFinite(parsedRateDate.getTime()) && parsedRateDate.toISOString().slice(0, 10) === purchaseRateDate;
  const canSubmit = !!selected && reason.trim().length >= 3 && qty > 0 && cost !== null && cost >= 0 &&
    (section === 'existenciaInicial' || hasOpening) &&
    (!usesUsdPurchase || (usdValue !== null && usdValue > 0 && rateValue !== null && rateValue > 0 && rateDateValid && convertedBs !== null)) &&
    (!outgoing(section) || qty <= selected.stock) &&
    !(section === 'existenciaInicial' && hasOpening);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;
    setError('');
    if (!selected) return;
    if (reason.trim().length < 3) { setError('Indica un motivo concreto de la operación (mínimo 3 caracteres).'); return; }
    if (selected.conversionPendiente || selected.costoMoneda === 'USD') {
      setError('Este producto tiene costo USD pendiente. Conviértelo a bolívares desde Inventario antes de registrarlo.');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) { setError('Indica una cantidad mayor que cero.'); return; }
    if (section !== 'existenciaInicial' && !hasOpening) { setError('Registra primero la existencia inicial del producto.'); return; }
    if (section === 'existenciaInicial' && hasOpening) { setError('La existencia inicial ya fue registrada. Costo actual: ' + formatNumberVE(currentCost) + '. Para modificarlo, registra una compra.'); return; }
    if (outgoing(section) && qty > selected.stock) { setError('Stock insuficiente. Disponible: ' + formatUnitsVE(selected.stock) + '. No se permiten existencias negativas.'); return; }
    if (section === 'existenciaInicial' && (cost === null || !Number.isFinite(cost) || cost < 0)) { setError('Indica el costo de apertura en Bs.'); return; }
    if (section === 'entradas' && usesUsdPurchase && (!usdValue || usdValue <= 0 || !rateValue || rateValue <= 0 || !rateDateValid || convertedBs === null)) {
      setError('Para una compra en USD indica el precio USD, la tasa Bs/USD y la fecha de aplicación válida.');
      return;
    }
    if (section === 'entradas' && (cost === null || !Number.isFinite(cost) || cost < 0)) { setError('Indica el nuevo precio en Bs o deja el campo vacío para conservar el costo actual.'); return; }

    const op = operationId || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `planilla-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    setOperationId(op);
    savingRef.current = true;
    setSaving(true);
    try {
      await onQuickDispatch({
        product: selected,
        section,
        quantity: round2(qty),
        unitCost: round2(cost ?? currentCost),
        operationId: op,
        operationKind,
        reason: reason.trim(),
        ...(usesUsdPurchase ? { purchaseUsd: usdValue!, purchaseRate: rateValue!, purchaseRateDate } : {}),
      });
      setOperationId('');
      setQuantity('1');
      setPurchaseCost('');
      setReason('');
      setPurchaseUsd('');
      setPurchaseRate('');
      setPurchaseRateDate(todayISO());
      setError('');
      if (section === 'existenciaInicial') setBaselineIds(prev => prev.includes(selected.id) ? prev : [...prev, selected.id]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar el movimiento.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  if (!products.some(p => !p.conversionPendiente && p.costoMoneda !== 'USD')) return (
    <div className="bg-white border border-slate-200 p-3 flex items-center justify-between gap-3 text-xs">
      <span className="text-slate-600">{products.length ? 'Los productos importados en USD deben convertirse a Bs desde Inventario antes de registrar movimientos.' : 'Primero agrega o importa los productos en Inventario.'}</span>
      <button type="button" onClick={onOpenInventoryModule} className="px-3 py-2 bg-slate-100 border rounded">Abrir Inventario</button>
    </div>
  );

  return (
    <form onSubmit={submit} className="bg-white border border-slate-200 p-3 sm:p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Package className="w-4 h-4 text-slate-500" />
        <div><h2 className="text-xs font-bold text-slate-900">Movimiento rápido · Planilla Oficial</h2><p className="text-[11px] text-slate-500">Selecciona el producto y registra aquí la operación. El Kardex conserva el historial.</p></div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"><div className="sm:col-span-12"><label className="block text-[11px] font-semibold mb-1">Motivo de la operación (obligatorio, se guarda en el Kardex)</label><input value={reason} onChange={e=>{setReason(e.target.value);setOperationId("");setError("");}} maxLength={240} placeholder="Ej. devolución por mercancía defectuosa, merma por vencimiento, ajuste por conteo…" className="w-full px-3 py-2 border rounded text-xs" required /></div>
        <div className="sm:col-span-4 relative">
          <label className="block text-[11px] font-semibold mb-1">Buscar producto</label>
          <div className="relative"><Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" /><input value={query} onChange={e => { setQuery(e.target.value); setSelectedId(''); setOperationId(''); }} placeholder="Código, nombre o categoría…" className="w-full pl-8 pr-2 py-2 border rounded text-xs" /></div>
          {query.trim() && !selected && <div className="absolute z-20 left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-white border rounded shadow-lg">
            {filtered.map(p => <button type="button" key={p.id} onClick={() => { setSelectedId(p.id); setQuery((p.codigo ? p.codigo + ' · ' : '') + p.descripcion); setPurchaseCost(''); setPurchaseUsd(''); setPurchaseRate(''); setOperationId(''); }} className="block w-full text-left px-3 py-2 hover:bg-slate-50 border-b last:border-0"><span className="block text-xs font-semibold">{p.descripcion}</span><span className="text-[10px] text-slate-500">{p.codigo || 'Sin código'} · Stock {formatUnitsVE(p.stock)}</span></button>)}
            {!filtered.length && <p className="p-3 text-xs text-slate-500">Sin coincidencias.</p>}
          </div>}
        </div>
        <div className="sm:col-span-3"><label className="block text-[11px] font-semibold mb-1">Tipo de operación</label><select value={operationKind} onChange={e => { const next=operationOptions.find(o => o.value===e.target.value); setOperationKind(e.target.value); if(next) setSection(next.section); setPurchaseCost(''); setPurchaseUsd(''); setPurchaseRate(''); setPurchaseRateDate(todayISO()); setError(''); setOperationId(''); }} className="w-full px-2 py-2 border rounded text-xs">{operationOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
        <div className="sm:col-span-2"><label className="block text-[11px] font-semibold mb-1">Cantidad</label><input value={quantity} onChange={e => { setQuantity(e.target.value); setOperationId(''); }} inputMode="decimal" placeholder="0" className="w-full px-2 py-2 border rounded text-xs text-right" /></div>
        <div className="sm:col-span-3">
          {section === 'existenciaInicial' && hasOpening ? <><label className="block text-[11px] font-semibold mb-1">Costo actual (Bs)</label><div className="px-2 py-2 border rounded bg-slate-50 text-xs text-right font-mono">{formatNumberVE(currentCost)}</div></>
            : section === 'existenciaInicial' ? <><label className="block text-[11px] font-semibold mb-1">Precio de costo inicial (Bs)</label><input value={purchaseCost} onChange={e => { setPurchaseCost(e.target.value); setOperationId(''); }} inputMode="decimal" placeholder="0,00" className="w-full px-2 py-2 border rounded text-xs text-right" /></>
              : section === 'entradas' ? <><label className="block text-[11px] font-semibold mb-1">Precio de costo actual (Bs)</label><div className="px-2 py-2 border rounded bg-slate-50 text-xs text-right font-mono">{selected ? formatNumberVE(selected.costoUnit) : '—'}</div></>
                : <><label className="block text-[11px] font-semibold mb-1">Costo actual ({costBasis === 'cpp' ? 'CPP' : 'Precio de costo'})</label><div className="px-2 py-2 border rounded bg-slate-50 text-xs text-right font-mono">{selected ? formatNumberVE(currentCost) : '—'}</div></>}
        </div>
      </div>

      {selected && section === 'entradas' && <div className="rounded-md border border-sky-200 bg-sky-50/50 p-3 space-y-3">
        <div><p className="text-xs font-semibold text-slate-900">Datos opcionales del precio de compra</p><p className="text-[11px] leading-5 text-slate-600">Puedes registrar la compra de dos maneras. Si la factura está en USD, completa el precio USD y la tasa. Si el costo ya está en Bs, deja USD vacío e introduce el precio en Bs; si no cambió, puedes dejar ambos vacíos para conservar el costo actual.</p></div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div><label className="block text-[11px] font-semibold mb-1">Nuevo precio de compra en USD (opcional)</label><input value={purchaseUsd} onChange={e => { setPurchaseUsd(e.target.value); setPurchaseCost(''); setOperationId(''); }} inputMode="decimal" placeholder="Ej. 12,50" className="w-full px-2 py-2 border rounded text-xs text-right bg-white" /></div>
          {usesUsdPurchase ? <>
            <div><label className="block text-[11px] font-semibold mb-1">Tasa aplicada a la compra (Bs/USD)</label><input value={purchaseRate} onChange={e => { setPurchaseRate(e.target.value); setOperationId(''); }} inputMode="decimal" placeholder="Ej. 875,00" className="w-full px-2 py-2 border rounded text-xs text-right bg-white" /></div>
            <div><label className="block text-[11px] font-semibold mb-1">Fecha de compra / aplicación de la tasa</label><input type="date" max={todayISO()} value={purchaseRateDate} onChange={e => { setPurchaseRateDate(e.target.value); setOperationId(''); }} className="w-full px-2 py-2 border rounded text-xs bg-white" /></div>
            <div className="sm:col-span-3"><label className="block text-[11px] font-semibold mb-1">Nuevo precio en Bs (convertido automáticamente)</label><div className="px-3 py-2 border rounded bg-white text-right font-mono text-sm font-semibold">{convertedBs === null ? 'Completa precio USD y tasa' : 'Bs ' + formatNumberVE(convertedBs)}</div><p className="mt-1 text-[10px] text-slate-600">Cálculo: precio USD × tasa aplicada. La fecha indicada identifica la compra y la aplicación de la tasa. El equivalente en Bs se registra en la planilla y el Kardex, conservando los datos originales.</p></div>
          </> : <div><label className="block text-[11px] font-semibold mb-1">Nuevo precio de compra en Bs (opcional)</label><input value={purchaseCost} onChange={e => { setPurchaseCost(e.target.value); setOperationId(''); }} inputMode="decimal" placeholder={'Vacío = conservar ' + formatNumberVE(selected.costoUnit)} className="w-full px-2 py-2 border rounded text-xs text-right bg-white" /></div>}
        </div>
      </div>}

      {selected && <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600"><span>Producto: <b>{selected.descripcion}</b></span><span>Stock disponible: <b className={selected.stock <= 0 ? 'text-red-700' : 'text-slate-900'}>{formatUnitsVE(selected.stock)}</b></span>{section === 'entradas' && <span>Precio de costo actual: <b>{formatNumberVE(selected.costoUnit)} Bs</b></span>}</div>}
      {selected && section !== 'existenciaInicial' && !hasOpening && <p className="text-xs text-amber-700">Registra primero la existencia inicial para habilitar compras y salidas.</p>}
      {section === 'existenciaInicial' && selected && hasOpening && <p className="text-xs text-slate-600">Apertura ya registrada. Costo actual: <b>{formatNumberVE(currentCost)}</b>. Las compras posteriores permiten actualizarlo.</p>}
      {outgoing(section) && selected && qty > selected.stock && <p className="text-xs text-red-700">Stock insuficiente: solo hay {formatUnitsVE(selected.stock)} unidades.</p>}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[11px] text-slate-500">Las salidas nunca pueden dejar el inventario en negativo. En compras puedes usar precio USD con tasa y fecha, o introducir directamente el precio en Bs.</p><button type="submit" disabled={!canSubmit || saving} className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#12304a] rounded disabled:opacity-40"><ArrowDownToLine className="w-3.5 h-3.5" />{saving ? 'Registrando…' : 'Autocompletar planilla'}</button></div>
    </form>
  );
};
