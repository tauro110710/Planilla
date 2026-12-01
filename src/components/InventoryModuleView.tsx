import React, { useMemo, useState } from 'react';
import { InventoryImportModal, ImportedInventoryRow } from './InventoryImportModal';
import {
  ArrowRight,
  Check,
  Edit3,
  PackagePlus,
  Plus,
  PlusCircle,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  CostBasis,
  InventoryProduct,
  PLANILLA_SECTION_OPTIONS,
  PlanillaSectionKey,
  ProductCategory,
} from '../types/planilla';
import {
  formatNumberVE,
  formatUnitsVE,
  parseFlexibleNumber,
  round2,
} from '../utils/calculations';
import {
  DispatchLineRequest,
  getProductCostByBasis,
} from '../utils/inventoryDispatch';

const CATEGORIES: ProductCategory[] = [
  'Lubricantes',
  'Repuestos',
  'Filtros',
  'Aditivos y Químicos',
  'Eléctrico',
  'Servicios',
];

interface QueueItem {
  productId: string;
  section: PlanillaSectionKey;
  quantity: number;
  unitCost: number;
}

interface InventoryModuleViewProps {
  products: InventoryProduct[];
  costBasis: CostBasis;
  onCostBasisChange: (basis: CostBasis) => void;
  hasPlanillaRows: boolean;
  onAddProduct: (product: Omit<InventoryProduct, 'id' | 'updatedAt' | 'cpp' | 'entradas'>) => void;
  onUpdateProduct: (id: string, patch: Partial<InventoryProduct>) => void;
  onRegisterEntry: (
    productId: string,
    unidades: number,
    costoUnitario: number,
    nota?: string
  ) => void;
  onDeleteProduct: (id: string) => void;
  onImportFromPlanilla: () => void;
  onDispatchToPlanilla: (
    items: DispatchLineRequest[],
    options: { mergeByProduct: boolean; updateCatalogStock: boolean }
  ) => void;
}

export const InventoryModuleView: React.FC<InventoryModuleViewProps> = ({
  products,
  costBasis,
  onCostBasisChange,
  hasPlanillaRows,
  onAddProduct,
  onUpdateProduct,
  onRegisterEntry,
  onDeleteProduct,
  onImportFromPlanilla,
  onDispatchToPlanilla,
}) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'Todas' | ProductCategory>('Todas');
  const [showNewForm, setShowNewForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);

  // Entry batch form state (per product "+ Entrada")
  const [entryProductId, setEntryProductId] = useState<string | null>(null);
  const [entryUnits, setEntryUnits] = useState('10');
  const [entryCost, setEntryCost] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [entryError, setEntryError] = useState('');

  // New / Edit product form state
  const [formCodigo, setFormCodigo] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formCat, setFormCat] = useState<ProductCategory>('Repuestos');
  const [formStock, setFormStock] = useState('1');
  const [formCosto, setFormCosto] = useState('');
  const [formVenta, setFormVenta] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // POS Dispatch Queue State
  const [targetSection, setTargetSection] = useState<PlanillaSectionKey>('salidas');
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [mergeByProduct, setMergeByProduct] = useState(true);
  const [updateCatalogStock, setUpdateCatalogStock] = useState(true);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'Todas' && p.categoria !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.codigo.toLowerCase().includes(q) ||
        p.descripcion.toLowerCase().includes(q) ||
        p.categoria.toLowerCase().includes(q)
      );
    });
  }, [products, search, selectedCategory]);

  const resetForm = () => {
    setFormCodigo('');
    setFormDesc('');
    setFormCat('Repuestos');
    setFormStock('1');
    setFormCosto('');
    setFormVenta('');
    setFormError(null);
    setEditingId(null);
    setShowNewForm(false);
  };

  const openEditForm = (product: InventoryProduct) => {
    setEditingId(product.id);
    setFormCodigo(product.codigo);
    setFormDesc(product.descripcion);
    setFormCat(product.categoria);
    setFormStock(String(product.stock).replace('.', ','));
    setFormCosto(String(product.costoUnit).replace('.', ','));
    setFormVenta(String(product.precioVenta).replace('.', ','));
    setFormError(null);
    setShowNewForm(true);
  };

  const openEntryForm = (product: InventoryProduct) => {
    setEntryProductId(product.id);
    setEntryUnits('10');
    setEntryCost(String(product.costoUnit).replace('.', ','));
    setEntryNote('');
    setEntryError('');
  };

  const handleSaveEntry = (e: React.FormEvent, product: InventoryProduct) => {
    e.preventDefault();
    const qty = parseFlexibleNumber(entryUnits);
    const cost = parseFlexibleNumber(entryCost);
    if (qty === null || cost === null || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(cost) || cost < 0) {
      setEntryError('Ingrese una cantidad mayor que cero y un costo numérico válido (cero o mayor).');
      return;
    }
    setEntryError('');
    onRegisterEntry(product.id, round2(qty), round2(cost), entryNote.trim() || undefined);
    setEntryProductId(null);
  };

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formDesc.trim()) {
      setFormError('Ingrese el nombre o descripción del producto o servicio.');
      return;
    }

    const stockParsed = parseFlexibleNumber(formStock);
    const costoParsed = parseFlexibleNumber(formCosto);
    const precioParsed = formVenta.trim() === '' ? null : parseFlexibleNumber(formVenta);
    if (stockParsed === null || costoParsed === null || (formVenta.trim() !== '' && precioParsed === null)) {
      setFormError('Ingrese valores numéricos válidos para stock y costo; el precio de venta puede dejarse vacío.');
      return;
    }
    const stock = stockParsed;
    const costoUnit = costoParsed;
    const precioVenta = precioParsed ?? costoUnit;
    if (!Number.isFinite(stock) || !Number.isFinite(costoUnit) || !Number.isFinite(precioVenta) ||
        stock < 0 || costoUnit < 0 || precioVenta < 0) {
      setFormError('Stock, costo y precio de venta deben ser valores válidos no negativos.');
      return;
    }

    let codigo = formCodigo.trim();
    if (!codigo) {
      let sequence = products.length + 1;
      do {
        codigo = `ART-${String(sequence++).padStart(3, '0')}`;
      } while (products.some((p) => p.codigo.trim().toLowerCase() === codigo.toLowerCase()));
    }
    const duplicateCode = products.some(
      (p) => p.id !== editingId && codigo !== '' && p.codigo.trim().toLowerCase() === codigo.toLowerCase()
    );
    if (duplicateCode) {
      setFormError('Ese código ya existe en el inventario. Use un código único.');
      return;
    }

    if (editingId) {
      onUpdateProduct(editingId, {
        codigo,
        descripcion: formDesc.trim(),
        categoria: formCat,
        stock: round2(stock),
        costoUnit: round2(costoUnit),
        precioVenta: round2(precioVenta),
      });
    } else {
      onAddProduct({
        codigo,
        descripcion: formDesc.trim(),
        categoria: formCat,
        stock: round2(stock),
        costoUnit: round2(costoUnit),
        precioVenta: round2(precioVenta),
      });
    }

    resetForm();
  };

  const handleBasisSwitch = (nextBasis: CostBasis) => {
    onCostBasisChange(nextBasis);
    setQueue((prev) =>
      prev.map((qItem) => {
        const prod = products.find((p) => p.id === qItem.productId);
        if (!prod) return qItem;
        return {
          ...qItem,
          unitCost: getProductCostByBasis(prod, nextBasis),
        };
      })
    );
  };

  const addToQueue = (product: InventoryProduct) => {
    setQueue((prev) => {
      const existing = prev.find((item) => item.productId === product.id && item.section === targetSection);
      if (existing) {
        if (targetSection === 'existenciaInicial' || targetSection === 'inventarioFinal') {
          // Snapshot quantities are set values; repeated selection must not increment them.
          return prev;
        }
        return prev.map((item) =>
          item.productId === product.id && item.section === targetSection
            ? { ...item, quantity: round2(item.quantity + 1) }
            : item
        );
      }
      const defaultQty =
        targetSection === 'existenciaInicial' || targetSection === 'inventarioFinal'
          ? product.stock > 0
            ? product.stock
            : 1
          : 1;
      return [
        ...prev,
        {
          productId: product.id,
          section: targetSection,
          quantity: defaultQty,
          unitCost: getProductCostByBasis(product, costBasis),
        },
      ];
    });
  };

  const updateQueueItem = (
    productId: string,
    section: PlanillaSectionKey,
    patch: Partial<{ quantity: number; unitCost: number }>
  ) => {
    setQueue((prev) =>
      prev.map((item) => (item.productId === productId && item.section === section ? { ...item, ...patch } : item))
    );
  };

  const removeFromQueue = (productId: string, section: PlanillaSectionKey) => {
    setQueue((prev) => prev.filter((item) => item.productId !== productId || item.section !== section));
  };

  const queueResolved = useMemo(() => {
    return queue
      .map((item) => {
        const product = products.find((p) => p.id === item.productId);
        if (!product) return null;
        return {
          ...item,
          product,
          total: round2(item.quantity * item.unitCost),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [queue, products]);

  const queueGrandTotal = useMemo(
    () => queueResolved.reduce((sum, item) => sum + item.total, 0),
    [queueResolved]
  );

  const handleSubmitDispatch = () => {
    if (queueResolved.length === 0) return;
    const invalid = queueResolved.some(
      (item) => !Number.isFinite(item.quantity) || item.quantity <= 0 || !Number.isFinite(item.unitCost) || item.unitCost < 0
    );
    if (invalid) {
      setQueueError('Revise las cantidades y costos: las unidades deben ser mayores que cero y los costos no pueden ser negativos.');
      return;
    }
    if (
      updateCatalogStock &&
      queueResolved.some((item) => updateCatalogStock && ['salidas', 'autoconsumo', 'retiros'].includes(item.section))
    ) {
      const outgoingByProduct = new Map<string, number>();
      for (const item of queueResolved) {
        if (['salidas', 'autoconsumo', 'retiros'].includes(item.section)) {
          outgoingByProduct.set(item.productId, (outgoingByProduct.get(item.productId) ?? 0) + item.quantity);
        }
      }
      const insufficient = queueResolved.filter((item) =>
        outgoingByProduct.has(item.productId) &&
        queueResolved.findIndex((candidate) => candidate.productId === item.productId) === queueResolved.indexOf(item) &&
        (outgoingByProduct.get(item.productId) ?? 0) > item.product.stock
      );
      if (insufficient.length > 0) {
        setQueueError(
          'Stock insuficiente: ' +
            insufficient.map((item) => `${item.product.descripcion} (disponible: ${formatUnitsVE(item.product.stock)})`).join('; ') +
            '. Ajuste las cantidades o desactive la actualización del stock del catálogo.'
        );
        return;
      }
    }
    setQueueError(null);

    const dispatchItems: DispatchLineRequest[] = queueResolved.map((item) => ({
      product: item.product,
      section: item.section,
      quantity: item.quantity,
      unitCost: item.unitCost,
    }));

    onDispatchToPlanilla(dispatchItems, {
      mergeByProduct,
      updateCatalogStock,
    });

    setQueue([]);
    setQueueError(null);
  };


  const currentSectionMeta = PLANILLA_SECTION_OPTIONS.find(
    (s) => s.key === targetSection
  );

  const entryTargetProduct = entryProductId
    ? products.find((p) => p.id === entryProductId) ?? null
    : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left 8 Columns: POS Product Catalog */}
      <section className="lg:col-span-8 min-w-0 w-full bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-xl font-bold text-slate-950">
              Inventario POS — Repuestos, Lubricantes y Servicios
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              Cada producto calcula su <strong>CPP (Costo Promedio Ponderado)</strong> según sus
              entradas de compra. Use el selector para reflejar en la planilla el{' '}
              <strong>Precio de Costo</strong> o el <strong>CPP</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>Importar Excel / CSV</span>
            </button>
            {hasPlanillaRows && (
              <button
                type="button"
                onClick={onImportFromPlanilla}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>Importar de Planilla Actual</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (showNewForm && !editingId) {
                  resetForm();
                } else {
                  setEditingId(null);
                  setFormCodigo('');
                  setFormDesc('');
                  setFormCat('Repuestos');
                  setFormStock('1');
                  setFormCosto('');
                  setFormVenta('');
                  setFormError(null);
                  setShowNewForm(true);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <PackagePlus className="w-4 h-4" />
              <span>Nuevo Producto</span>
            </button>
          </div>
        </div>

        {/* Inline Add / Edit Form */}
        {showNewForm && (
          <form
            onSubmit={handleSaveProduct}
            className="bg-slate-50 border border-slate-300 p-4 space-y-3"
          >
            {entryError && <p role="alert" className="text-xs text-red-700 font-medium">{entryError}</p>}
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold text-slate-900">
                {editingId ? 'Editar Producto o Servicio' : 'Registrar Nuevo Producto o Servicio'}
              </h2>
              <button
                type="button"
                onClick={resetForm}
                aria-label="Cerrar formulario"
                className="text-slate-400 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Código
                </label>
                <input
                  type="text"
                  value={formCodigo}
                  onChange={(e) => setFormCodigo(e.target.value)}
                  placeholder="LUB-01"
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Descripción *
                </label>
                <input
                  type="text"
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  placeholder="Ej. Aceite 20W50 Mineral"
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Categoría
                </label>
                <select
                  value={formCat}
                  onChange={(e) => setFormCat(e.target.value as ProductCategory)}
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-1">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Stock
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={formStock}
                  onChange={(e) => setFormStock(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs font-mono text-right bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Precio Costo
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={formCosto}
                  onChange={(e) => setFormCosto(e.target.value)}
                  placeholder="0,00"
                  className="w-full px-2 py-1.5 text-xs font-mono text-right bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                />
              </div>

              <div className="sm:col-span-1">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  P. Venta
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={formVenta}
                  onChange={(e) => setFormVenta(e.target.value)}
                  placeholder="0,00"
                  className="w-full px-2 py-1.5 text-xs font-mono text-right bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>

            {formError && <p className="text-xs text-red-700 font-medium">{formError}</p>}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={resetForm}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{editingId ? 'Guardar Cambios' : 'Agregar al Catálogo'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Register New Purchase Entry Batch (updates CPP automatically) */}
        {entryTargetProduct && (
          <form
            onSubmit={(e) => handleSaveEntry(e, entryTargetProduct)}
            className="bg-slate-50 border border-slate-300 p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xs font-bold text-slate-900">
                  Registrar Nueva Entrada (Compra) — {entryTargetProduct.descripcion}
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  Stock actual: {formatUnitsVE(entryTargetProduct.stock)} · Costo actual:{' '}
                  {formatNumberVE(entryTargetProduct.costoUnit)} · CPP actual:{' '}
                  {formatNumberVE(entryTargetProduct.cpp)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEntryProductId(null)}
                aria-label="Cerrar entrada"
                className="text-slate-400 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Unidades de Entrada
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={entryUnits}
                  onChange={(e) => setEntryUnits(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono text-right bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Precio de Costo Entrada
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={entryCost}
                  onChange={(e) => setEntryCost(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono text-right bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Referencia / Factura (Opcional)
                </label>
                <input
                  type="text"
                  value={entryNote}
                  onChange={(e) => setEntryNote(e.target.value)}
                  placeholder="Ej. Compra Fact. 00412"
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
                />
              </div>

              <div className="sm:col-span-2 flex justify-end">
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Guardar</span>
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-md">
            {(['Todas', ...CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                  selectedCategory === cat
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar producto o código..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-md focus:outline-none focus:bg-white focus:border-slate-900"
            />
          </div>
        </div>

        {/* Catalog Table */}
        {products.length === 0 ? (
          <div className="border border-dashed border-slate-300 py-12 px-6 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-900">
              Su catálogo POS de repuestos, lubricantes y servicios está vacío
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Registre sus productos manualmente o impórtelos desde la planilla que ya tiene abierta.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowNewForm(true)}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
              >
                Registrar Primer Producto
              </button>
              {hasPlanillaRows && (
                <button
                  type="button"
                  onClick={onImportFromPlanilla}
                  className="px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Importar de Planilla Actual
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-700">
                  <th className="py-2 px-3">Código</th>
                  <th className="py-2 px-3">Descripción</th>
                  <th className="py-2 px-3 text-right">Stock</th>
                  <th
                    className={`py-2 px-3 text-right ${
                      costBasis === 'precio_costo' ? 'text-slate-950 bg-slate-100' : ''
                    }`}
                  >
                    Precio de Costo
                  </th>
                  <th
                    className={`py-2 px-3 text-right ${
                      costBasis === 'cpp' ? 'text-slate-950 bg-slate-100' : ''
                    }`}
                  >
                    CPP
                  </th>
                  <th className="py-2 px-3 text-right">P. Venta</th>
                  <th className="py-2 px-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No se encontraron artículos con el filtro actual.
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((product) => {
                    const inQueue = queue.some((q) => q.productId === product.id && q.section === targetSection);
                    return (
                      <tr
                        key={product.id}
                        className={`transition-colors ${
                          inQueue ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                          {product.codigo || '—'}
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-medium text-slate-900">
                            {product.descripcion}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {product.categoria}
                            <span aria-hidden="true"> · </span>
                            <span>{product.entradas.length} entrada(s)</span>
                          </div>
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            product.stock <= 0 ? 'text-red-700 font-semibold' : 'text-slate-800'
                          }`}
                        >
                          {product.categoria === 'Servicios'
                            ? 'Servicio'
                            : formatUnitsVE(product.stock)}
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            costBasis === 'precio_costo'
                              ? 'font-bold text-slate-950 bg-slate-100/70'
                              : 'text-slate-600'
                          }`}
                        >
                          {formatNumberVE(product.costoUnit)}
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            costBasis === 'cpp'
                              ? 'font-bold text-slate-950 bg-slate-100/70'
                              : 'text-slate-600'
                          }`}
                        >
                          {formatNumberVE(product.cpp)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {formatNumberVE(product.precioVenta)}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEntryForm(product)}
                              title="Registrar nueva compra/entrada para actualizar el CPP"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-800 bg-white border border-slate-300 rounded-sm hover:bg-slate-100 transition-colors"
                            >
                              <PlusCircle className="w-3 h-3" />
                              <span>Entrada</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => addToQueue(product)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-slate-900 rounded-sm hover:bg-slate-800 transition-colors"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Seleccionar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditForm(product)}
                              title="Editar producto"
                              aria-label={`Editar ${product.descripcion}`}
                              className="p-1 text-slate-500 hover:text-slate-900"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                removeFromQueue(product.id, targetSection);
                                onDeleteProduct(product.id);
                              }}
                              title="Eliminar producto"
                              aria-label={`Eliminar ${product.descripcion}`}
                              className="p-1 text-slate-400 hover:text-red-700"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Right 4 Columns: Cost Basis Selector & Export Queue to Planilla */}
      <aside className="lg:col-span-4 min-w-0 w-full bg-white border border-slate-200 p-4 sm:p-5 space-y-4 lg:sticky lg:top-4">
        <div className="border-b border-slate-200 pb-3">
          <h2 className="text-sm font-bold text-slate-950">
            Exportar a Planilla Oficial
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Seleccione el costo aplicado a la planilla y el encabezado donde se registrarán
            los artículos.
          </p>
        </div>

        {/* Global Cost Basis Switch: Precio de Costo vs CPP */}
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-slate-800">
            1. Costo reflejado en la Planilla
          </label>
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => handleBasisSwitch('precio_costo')}
              className={`px-2.5 py-2 text-xs font-semibold rounded-sm transition-colors ${
                costBasis === 'precio_costo'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Precio de Costo
            </button>
            <button
              type="button"
              onClick={() => handleBasisSwitch('cpp')}
              className={`px-2.5 py-2 text-xs font-semibold rounded-sm transition-colors ${
                costBasis === 'cpp'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              CPP
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Al cambiar entre <strong>Precio de Costo</strong> y <strong>CPP</strong>, la
            planilla oficial actualiza automáticamente los costos de sus productos.
          </p>
        </div>

        {/* Section Header Selector */}
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-slate-800">
            2. Encabezado de destino en la planilla
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {PLANILLA_SECTION_OPTIONS.map((sec) => {
              const active = targetSection === sec.key;
              return (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => setTargetSection(sec.key)}
                  className={`px-2.5 py-2 text-[11px] font-semibold rounded-md border text-left transition-colors ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {sec.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Items Queue */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800">
              3. Artículos seleccionados ({queueResolved.length})
            </span>
            {queueResolved.length > 0 && (
              <button
                type="button"
                onClick={() => setQueue([])}
                className="text-[11px] text-slate-500 hover:text-slate-900"
              >
                Vaciar lista
              </button>
            )}
          </div>

          {queueResolved.length === 0 ? (
            <div className="border border-dashed border-slate-200 py-8 px-4 text-center text-xs text-slate-500">
              Haga clic en &ldquo;Seleccionar&rdquo; en cualquier producto del catálogo para
              preparar el envío hacia{' '}
              <span className="font-semibold text-slate-800">
                {currentSectionMeta?.label}
              </span>
              .
            </div>
          ) : (
            <div className="border border-slate-200 divide-y divide-slate-200 max-h-[280px] overflow-y-auto">
              {queueResolved.map((item) => (
                <div key={`${item.productId}-${item.section}`} className="p-2.5 space-y-2 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {item.product.descripcion}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {item.product.codigo || 'Sin código'} ·{' '}
                        {costBasis === 'cpp' ? 'CPP' : 'Precio Costo'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFromQueue(item.productId, item.section)}
                      aria-label={`Quitar ${item.product.descripcion}`}
                      className="text-slate-400 hover:text-red-700 shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 items-end">
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">
                        UNID.
                      </label>
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        value={item.quantity}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          updateQueueItem(item.productId, item.section, {
                            quantity: Number.isFinite(val) && val >= 0 ? val : 0,
                          });
                        }}
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums text-right border border-slate-300 rounded-sm focus:outline-none focus:border-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">
                        {costBasis === 'cpp' ? 'CPP' : 'COSTO UNIT.'}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={item.unitCost}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          updateQueueItem(item.productId, item.section, {
                            unitCost: Number.isFinite(val) && val >= 0 ? val : 0,
                          });
                        }}
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums text-right border border-slate-300 rounded-sm focus:outline-none focus:border-slate-900"
                      />
                    </div>
                    <div className="text-right pb-1">
                      <span className="block text-[10px] text-slate-500">TOTAL</span>
                      <span className="text-xs font-mono tabular-nums font-semibold text-slate-950">
                        {formatNumberVE(item.total)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Options & Total */}
        <div className="space-y-2 pt-2 border-t border-slate-200 text-xs text-slate-600">
          <label className="flex items-start gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={mergeByProduct}
              onChange={(e) => setMergeByProduct(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
            />
            <span>
              Si el producto ya está en la planilla, completar su misma fila y recalcular el
              Inventario Final
            </span>
          </label>

          <label className="flex items-start gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={updateCatalogStock}
              onChange={(e) => setUpdateCatalogStock(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
            />
            <span>Actualizar stock y entradas del inventario POS automáticamente</span>
          </label>
        </div>

        <div className="pt-2 border-t border-slate-200 space-y-3">
          {queueError && <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 px-3 py-2 rounded">{queueError}</div>}
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-600 font-medium">Total a registrar</span>
            <span className="font-mono tabular-nums text-sm font-bold text-slate-950">
              {formatNumberVE(queueGrandTotal)}
            </span>
          </div>

          <button
            type="button"
            disabled={queueResolved.length === 0}
            onClick={handleSubmitDispatch}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            <span>
              Enviar a {currentSectionMeta?.shortLabel} en Planilla
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </aside>
      </div>
      {showImportModal && (
        <InventoryImportModal
          products={products}
          onClose={() => setShowImportModal(false)}
          onImport={(importRows: ImportedInventoryRow[]) => {
            const today = new Date().toISOString().slice(0, 10);
            const imported = importRows.map((item) => {
              const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `import-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
              const entradas = item.stock > 0 ? [{ id: `init-${id}`, fecha: today, unidades: item.stock, costoUnitario: item.costoUnit, nota: 'Stock inicial importado' }] : [];
              return { ...item, id, entradas, cpp: item.costoUnit, updatedAt: new Date().toISOString() };
            });
            setProducts((prev) => [...imported, ...prev]);
            setShowImportModal(false);
            showFeedback(`Importación completada: ${imported.length} artículos agregados al inventario.`);
          }}
        />
      )}
    </div>
  );
};