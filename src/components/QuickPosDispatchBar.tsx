import React, { useMemo, useState } from 'react';
import { ArrowDownToLine, Package } from 'lucide-react';
import {
  CostBasis,
  InventoryProduct,
  PLANILLA_SECTION_OPTIONS,
  PlanillaSectionKey,
} from '../types/planilla';
import { formatNumberVE, parseFlexibleNumber, round2 } from '../utils/calculations';
import {
  DispatchLineRequest,
  getProductCostByBasis,
} from '../utils/inventoryDispatch';

interface QuickPosDispatchBarProps {
  products: InventoryProduct[];
  costBasis: CostBasis;
  onQuickDispatch: (item: DispatchLineRequest) => void;
  onOpenInventoryModule: () => void;
}

export const QuickPosDispatchBar: React.FC<QuickPosDispatchBarProps> = ({
  products,
  costBasis,
  onQuickDispatch,
  onOpenInventoryModule,
}) => {
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [section, setSection] = useState<PlanillaSectionKey>('salidas');
  const [quantity, setQuantity] = useState<string>('1');
  const [customUnitCost, setCustomUnitCost] = useState<string>('');\n  const [formError, setFormError] = useState<string | null>(null);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? null,
    [products, selectedProductId]
  );

  const handleProductSelect = (id: string) => {
    setSelectedProductId(id);
    const prod = products.find((p) => p.id === id);
    if (prod) {
      setCustomUnitCost(String(getProductCostByBasis(prod, costBasis)));
    } else {
      setCustomUnitCost('');
    }
  };

  const handleSectionSelect = (nextSec: PlanillaSectionKey) => {
    setSection(nextSec);
    if (selectedProduct) {
      setCustomUnitCost(String(getProductCostByBasis(selectedProduct, costBasis)));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;
    const qty = parseFlexibleNumber(quantity);
    const unit = customUnitCost.trim() === '' ? getProductCostByBasis(selectedProduct, costBasis) : parseFlexibleNumber(customUnitCost);
    if (qty === null || qty <= 0) {
      setFormError('Ingrese una cantidad válida mayor que cero.');
      return;
    }
    if (unit === null || unit < 0) {
      setFormError('Ingrese un costo válido. Puede usar coma o punto decimal.');
      return;
    }
    setFormError(null);
    onQuickDispatch({
      product: selectedProduct,
      section,
      quantity: round2(qty),
      unitCost: round2(unit),
    });
    setQuantity('1');
  };

  if (products.length === 0) {
    return (
      <div className="bg-white border border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-slate-600 min-w-0">
          <Package className="w-4 h-4 text-slate-500 shrink-0" />
          <span>
            Cargue sus repuestos, lubricantes y servicios en el módulo{' '}
            <strong className="font-semibold text-slate-900">Inventario POS</strong> para
            autocompletar la planilla por encabezado en un clic.
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenInventoryModule}
          className="px-3 py-1.5 text-xs font-semibold text-slate-900 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
        >
          Ir a Inventario POS
        </button>
      </div>
    );
  }

  const previewTotal =
    selectedProduct &&
    Number.isFinite(Number(quantity)) &&
    Number.isFinite(Number(customUnitCost))
      ? round2(Number(quantity) * Number(customUnitCost))
      : 0;

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white border border-slate-200 p-3 sm:px-4 sm:py-3 grid grid-cols-2 sm:grid-cols-12 gap-3 items-end"
    >
      <div className="col-span-2 sm:col-span-12">
        {formError && <p role="alert" className="text-xs text-red-700">{formError}</p>}
      </div>
      <div className="col-span-2 sm:col-span-4 min-w-0">
        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
          Carga rápida desde Inventario POS
        </label>
        <select
          value={selectedProductId}
          onChange={(e) => handleProductSelect(e.target.value)}
          className="w-full min-w-0 px-2.5 py-2 sm:py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:bg-white focus:border-slate-900"
        >
          <option value="">Seleccionar repuesto, lubricante o servicio...</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.codigo ? `[${p.codigo}] ` : ''}
              {p.descripcion} — Costo: {formatNumberVE(p.costoUnit)} · CPP:{' '}
              {formatNumberVE(p.cpp)}
            </option>
          ))}
        </select>
      </div>

      <div className="col-span-2 sm:col-span-3 min-w-0">
        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
          Encabezado en la Planilla
        </label>
        <select
          value={section}
          onChange={(e) => handleSectionSelect(e.target.value as PlanillaSectionKey)}
          className="w-full min-w-0 px-2.5 py-2 sm:py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:bg-white focus:border-slate-900"
        >
          {PLANILLA_SECTION_OPTIONS.map((opt) => (
            <option key={opt.key} value={opt.key}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <div className="col-span-1 sm:col-span-1 min-w-0">
        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
          UNID.
        </label>
        <input
          type="number"
          min="0.01"
          step="any"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          className="w-full min-w-0 px-2.5 py-2 sm:py-1.5 text-xs font-mono tabular-nums text-right bg-slate-50 border border-slate-300 rounded-md focus:outline-none focus:bg-white focus:border-slate-900"
        />
      </div>

      <div className="col-span-1 sm:col-span-2 min-w-0">
        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
          {costBasis === 'cpp' ? 'CPP' : 'PRECIO COSTO'}
        </label>
        <input
          type="number"
          min="0"
          step="any"
          value={customUnitCost}
          onChange={(e) => setCustomUnitCost(e.target.value)}
          placeholder="0.00"
          className="w-full min-w-0 px-2.5 py-2 sm:py-1.5 text-xs font-mono tabular-nums text-right bg-slate-50 border border-slate-300 rounded-md focus:outline-none focus:bg-white focus:border-slate-900"
        />
      </div>

      <div className="col-span-2 sm:col-span-2 flex items-center justify-between sm:justify-end gap-2">
        <div className="text-left sm:text-right sm:hidden">
          <span className="block text-[10px] text-slate-500">TOTAL</span>
          <span className="text-xs font-mono tabular-nums font-semibold text-slate-950">
            {formatNumberVE(previewTotal)}
          </span>
        </div>
        <button
          type="submit"
          disabled={!selectedProduct}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 sm:py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
        >
          <ArrowDownToLine className="w-3.5 h-3.5" />
          <span>Autocompletar</span>
        </button>
      </div>
    </form>
  );
};
