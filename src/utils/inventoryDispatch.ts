import {
  CostBasis,
  InventoryProduct,
  PlanillaRow,
  PlanillaSectionKey,
  ProductCategory,
  ProductEntryBatch,
} from '../types/planilla';
import {
  computeProductCPP,
  createEmptyRow,
  recalculateInventarioFinal,
  round2,
  rowHasData,
} from './calculations';

export interface DispatchLineRequest {
  product: InventoryProduct;
  section: PlanillaSectionKey;
  quantity: number;
  unitCost: number;
}

export function normalizeInventoryProduct(
  raw: Partial<InventoryProduct> & { id: string; descripcion: string }
): InventoryProduct {
  const stock = Number.isFinite(raw.stock) ? Number(raw.stock) : 0;
  const costoUnit = Number.isFinite(raw.costoUnit) ? Number(raw.costoUnit) : 0;
  const precioVenta = Number.isFinite(raw.precioVenta)
    ? Number(raw.precioVenta)
    : costoUnit;

  let entradas: ProductEntryBatch[] = Array.isArray(raw.entradas)
    ? raw.entradas
    : [];

  if (entradas.length === 0 && stock > 0 && costoUnit > 0) {
    entradas = [
      {
        id: `init-${raw.id}`,
        fecha: new Date().toISOString().slice(0, 10),
        unidades: stock,
        costoUnitario: costoUnit,
        nota: 'Stock inicial',
      },
    ];
  }

  const cpp =
    typeof raw.cpp === 'number' && Number.isFinite(raw.cpp) && raw.cpp > 0
      ? raw.cpp
      : computeProductCPP(entradas, costoUnit);

  return {
    id: raw.id,
    codigo: raw.codigo ?? '',
    descripcion: raw.descripcion,
    categoria: raw.categoria ?? 'Repuestos',
    stock: round2(stock),
    costoUnit: round2(costoUnit),
    cpp: round2(cpp),
    entradas,
    precioVenta: round2(precioVenta),
    updatedAt: raw.updatedAt ?? new Date().toISOString(),
  };
}

export function getProductCostByBasis(
  product: InventoryProduct,
  costBasis: CostBasis
): number {
  return costBasis === 'cpp' ? product.cpp : product.costoUnit;
}

export function applyDispatchToRows(
  currentRows: PlanillaRow[],
  items: DispatchLineRequest[],
  options: {
    mergeByProduct: boolean;
    autoCalculateFinal: boolean;
    costBasis: CostBasis;
    products: InventoryProduct[];
  }
): PlanillaRow[] {
  let nextRows = currentRows.filter(rowHasData);

  for (const item of items) {
    const qty = round2(item.quantity);
    const unit = round2(item.unitCost);
    const total = round2(qty * unit);

    if (qty <= 0) continue;

    let targetIndex = -1;
    if (options.mergeByProduct) {
      const codeNorm = item.product.codigo.trim().toLowerCase();
      const descNorm = item.product.descripcion.trim().toLowerCase();
      targetIndex = nextRows.findIndex((r) => {
        if (r.productId && r.productId === item.product.id) return true;
        if (codeNorm && r.codigo.trim().toLowerCase() === codeNorm) return true;
        return descNorm !== '' && r.descripcion.trim().toLowerCase() === descNorm;
      });
    }

    let row: PlanillaRow;
    if (targetIndex >= 0) {
      row = { ...nextRows[targetIndex], productId: item.product.id };
      if (!row.codigo.trim() && item.product.codigo.trim()) {
        row.codigo = item.product.codigo.trim();
      }
      if (!row.descripcion.trim() && item.product.descripcion.trim()) {
        row.descripcion = item.product.descripcion.trim();
      }
    } else {
      row = createEmptyRow(nextRows.length);
      row.productId = item.product.id;
      row.codigo = item.product.codigo.trim();
      row.descripcion = item.product.descripcion.trim();
    }

    if (item.section === 'retiros') {
      const prevUnid = targetIndex >= 0 ? row.retiros.unid ?? 0 : 0;
      const prevTotal = targetIndex >= 0 ? row.retiros.total ?? 0 : 0;
      row.retiros = {
        unid: round2(prevUnid + qty),
        total: round2(prevTotal + total),
      };
    } else {
      const prev = row[item.section];
      const prevUnid = targetIndex >= 0 ? prev.unid ?? 0 : 0;
      const prevTotal = targetIndex >= 0 ? prev.costoTotal ?? 0 : 0;
      const combinedUnid = round2(prevUnid + qty);
      const combinedTotal = round2(prevTotal + total);
      const weightedUnit =
        combinedUnid > 0 ? round2(combinedTotal / combinedUnid) : unit;

      row[item.section] = {
        unid: combinedUnid,
        costoUnit: targetIndex >= 0 && prevUnid > 0 ? weightedUnit : unit,
        costoTotal: combinedTotal,
      };
    }

    if (options.autoCalculateFinal && item.section !== 'inventarioFinal') {
      row = recalculateInventarioFinal(row, options.costBasis, item.product);
    }

    if (targetIndex >= 0) {
      nextRows[targetIndex] = row;
    } else {
      nextRows.push(row);
    }
  }

  return nextRows.length > 0 ? nextRows : [createEmptyRow(0)];
}

export function extractProductsFromPlanillaRows(
  rows: PlanillaRow[]
): InventoryProduct[] {
  const result: InventoryProduct[] = [];
  const seen = new Set<string>();
  const today = new Date().toISOString().slice(0, 10);

  for (const row of rows) {
    const desc = row.descripcion.trim();
    const code = row.codigo.trim();
    if (!desc && !code) continue;

    const key = `${code.toLowerCase()}::${desc.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const costoUnit =
      row.entradas.costoUnit ??
      row.existenciaInicial.costoUnit ??
      row.inventarioFinal.costoUnit ??
      row.salidas.costoUnit ??
      0;

    const precioVenta =
      costoUnit > 0 ? round2(costoUnit * 1.3) : 0;

    const stock =
      row.inventarioFinal.unid ??
      row.entradas.unid ??
      row.existenciaInicial.unid ??
      0;

    const entradas: ProductEntryBatch[] = [];
    if ((row.existenciaInicial.unid ?? 0) > 0 && (row.existenciaInicial.costoUnit ?? 0) >= 0) {
      entradas.push({
        id: `ei-${result.length}-${Date.now()}`,
        fecha: today,
        unidades: row.existenciaInicial.unid ?? 0,
        costoUnitario: row.existenciaInicial.costoUnit ?? costoUnit,
        nota: 'Existencia inicial',
      });
    }
    if ((row.entradas.unid ?? 0) > 0 && (row.entradas.costoUnit ?? 0) >= 0) {
      entradas.push({
        id: `ent-${result.length}-${Date.now()}`,
        fecha: today,
        unidades: row.entradas.unid ?? 0,
        costoUnitario: row.entradas.costoUnit ?? costoUnit,
        nota: 'Entrada importada',
      });
    }
    if (entradas.length === 0 && stock > 0) {
      entradas.push({
        id: `stk-${result.length}-${Date.now()}`,
        fecha: today,
        unidades: stock,
        costoUnitario: costoUnit,
        nota: 'Importado de planilla',
      });
    }

    const lower = desc.toLowerCase();
    let categoria: ProductCategory = 'Repuestos';
    if (lower.includes('aceite') || lower.includes('valvulina')) {
      categoria = 'Lubricantes';
    } else if (lower.includes('filtro')) {
      categoria = 'Filtros';
    } else if (
      lower.includes('silic') ||
      lower.includes('flush') ||
      lower.includes('limpia') ||
      lower.includes('octanaje')
    ) {
      categoria = 'Aditivos y Químicos';
    } else if (
      lower.includes('buj') ||
      lower.includes('rel') ||
      lower.includes('bomb') ||
      lower.includes('fusib')
    ) {
      categoria = 'Eléctrico';
    } else if (lower.includes('serv') || lower.includes('cambio') || lower.includes('mano')) {
      categoria = 'Servicios';
    }

    result.push({
      id:
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `prod-${Date.now()}-${result.length}`,
      codigo: code || `ART-${String(result.length + 1).padStart(3, '0')}`,
      descripcion: desc,
      categoria,
      stock: round2(stock),
      costoUnit: round2(costoUnit),
      cpp: computeProductCPP(entradas, costoUnit),
      entradas,
      precioVenta: round2(precioVenta),
      updatedAt: new Date().toISOString(),
    });
  }

  return result;
}

export function createStarterCatalog(): InventoryProduct[] {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  const rawItems: Array<{
    codigo: string;
    descripcion: string;
    categoria: ProductCategory;
    stock: number;
    costoUnit: number;
    precioVenta: number;
    entradas: ProductEntryBatch[];
  }> = [
    {
      codigo: 'LUB-20W50',
      descripcion: 'Aceite 20W50 Mineral (1L)',
      categoria: 'Lubricantes',
      stock: 48,
      costoUnit: 4.8,
      precioVenta: 6.8,
      entradas: [
        { id: 's1-a', fecha: today, unidades: 24, costoUnitario: 4.2, nota: 'Lote 1' },
        { id: 's1-b', fecha: today, unidades: 24, costoUnitario: 4.8, nota: 'Lote 2' },
      ],
    },
    {
      codigo: 'LUB-80W90',
      descripcion: 'Valvulina 80W90',
      categoria: 'Lubricantes',
      stock: 15,
      costoUnit: 4.1,
      precioVenta: 5.8,
      entradas: [
        { id: 's2-a', fecha: today, unidades: 10, costoUnitario: 3.8, nota: 'Lote 1' },
        { id: 's2-b', fecha: today, unidades: 5, costoUnitario: 4.1, nota: 'Lote 2' },
      ],
    },
    {
      codigo: 'FIL-GAS01',
      descripcion: 'Filtro de Gasolina Universal',
      categoria: 'Filtros',
      stock: 55,
      costoUnit: 2.25,
      precioVenta: 3.5,
      entradas: [
        { id: 's3-a', fecha: today, unidades: 55, costoUnitario: 2.25, nota: 'Compra inicial' },
      ],
    },
    {
      codigo: 'FIL-ACE01',
      descripcion: 'Filtro de Aceite',
      categoria: 'Filtros',
      stock: 30,
      costoUnit: 4.4,
      precioVenta: 6.4,
      entradas: [
        { id: 's4-a', fecha: today, unidades: 20, costoUnitario: 4.1, nota: 'Lote 1' },
        { id: 's4-b', fecha: today, unidades: 10, costoUnitario: 4.4, nota: 'Lote 2' },
      ],
    },
    {
      codigo: 'ELE-BUJ01',
      descripcion: 'Bujía Estándar',
      categoria: 'Eléctrico',
      stock: 40,
      costoUnit: 1.5,
      precioVenta: 2.5,
      entradas: [
        { id: 's5-a', fecha: today, unidades: 40, costoUnitario: 1.5, nota: 'Compra inicial' },
      ],
    },
    {
      codigo: 'ELE-REL01',
      descripcion: 'Relé 12V 40A',
      categoria: 'Eléctrico',
      stock: 20,
      costoUnit: 1.5,
      precioVenta: 2.8,
      entradas: [
        { id: 's6-a', fecha: today, unidades: 20, costoUnitario: 1.5, nota: 'Compra inicial' },
      ],
    },
    {
      codigo: 'ADI-FLU01',
      descripcion: 'Flush Limpiador de Motor',
      categoria: 'Aditivos y Químicos',
      stock: 12,
      costoUnit: 4.5,
      precioVenta: 6.8,
      entradas: [
        { id: 's7-a', fecha: today, unidades: 12, costoUnitario: 4.5, nota: 'Compra inicial' },
      ],
    },
    {
      codigo: 'ADI-SIL01',
      descripcion: 'Silicón Gris Alta Temperatura',
      categoria: 'Aditivos y Químicos',
      stock: 24,
      costoUnit: 1.5,
      precioVenta: 2.5,
      entradas: [
        { id: 's8-a', fecha: today, unidades: 24, costoUnitario: 1.5, nota: 'Compra inicial' },
      ],
    },
    {
      codigo: 'REP-DUC01',
      descripcion: 'Ducha Grafito',
      categoria: 'Repuestos',
      stock: 12,
      costoUnit: 3.0,
      precioVenta: 4.5,
      entradas: [
        { id: 's9-a', fecha: today, unidades: 12, costoUnitario: 3.0, nota: 'Compra inicial' },
      ],
    },
    {
      codigo: 'SRV-CAM01',
      descripcion: 'Servicio Cambio de Aceite y Filtro',
      categoria: 'Servicios',
      stock: 999,
      costoUnit: 5.0,
      precioVenta: 12.0,
      entradas: [
        { id: 's10-a', fecha: today, unidades: 1, costoUnitario: 5.0, nota: 'Costo base servicio' },
      ],
    },
  ];

  return rawItems.map((item, idx) => ({
    ...item,
    id:
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `starter-${Date.now()}-${idx}`,
    cpp: computeProductCPP(item.entradas, item.costoUnit),
    updatedAt: now,
  }));
}
