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
  const stock = typeof raw.stock === 'number' && Number.isFinite(raw.stock) ? raw.stock : 0;
  const costoUnit = typeof raw.costoUnit === 'number' && Number.isFinite(raw.costoUnit) && raw.costoUnit >= 0 ? raw.costoUnit : 0;
  const precioVenta = typeof raw.precioVenta === 'number' && Number.isFinite(raw.precioVenta) && raw.precioVenta >= 0
    ? raw.precioVenta
    : costoUnit;

  // Filter corrupted/incomplete persisted batches before they participate in CPP.
  let entradas: ProductEntryBatch[] = Array.isArray(raw.entradas)
    ? raw.entradas.filter((batch) =>
        batch && typeof batch.id === 'string' &&
        typeof batch.fecha === 'string' &&
        typeof batch.unidades === 'number' && Number.isFinite(batch.unidades) && batch.unidades > 0 &&
        typeof batch.costoUnitario === 'number' && Number.isFinite(batch.costoUnitario) && batch.costoUnitario >= 0
      )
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

  // Apply movements in a consistent order; ending-inventory snapshots must be last regardless of queue order.
  const sectionOrder: Record<PlanillaSectionKey, number> = {
    existenciaInicial: 0, entradas: 1, salidas: 2, autoconsumo: 3, retiros: 4, inventarioFinal: 5,
  };
  const orderedItems = items.map((item, index) => ({ item, index })).sort((a, b) =>
    (sectionOrder[a.item?.section] ?? 99) - (sectionOrder[b.item?.section] ?? 99) || a.index - b.index
  ).map(({ item }) => item);

  for (const item of orderedItems) {
    // Ignore malformed dispatch values so NaN/Infinity cannot contaminate a planilla.
    if (!item || !item.product || !['existenciaInicial', 'entradas', 'salidas', 'autoconsumo', 'inventarioFinal', 'retiros'].includes(item.section) ||
        typeof item.quantity !== 'number' || !Number.isFinite(item.quantity) ||
        typeof item.unitCost !== 'number' || !Number.isFinite(item.unitCost) || item.unitCost < 0) continue;
    const qty = round2(item.quantity);
    const unit = round2(item.unitCost);
    const total = round2(qty * unit);

    if (!Number.isFinite(qty) || !Number.isFinite(unit) || !Number.isFinite(total) || qty <= 0 ||
        typeof item.product.id !== 'string' || !item.product.id.trim() ||
        typeof item.product.descripcion !== 'string') continue;
    const productCode = typeof item.product.codigo === 'string' ? item.product.codigo.trim() : '';
    const productDescription = item.product.descripcion.trim();

    let targetIndex = -1;
    if (options.mergeByProduct) {
      const codeNorm = productCode.toLowerCase();
      const descNorm = productDescription.toLowerCase();
      targetIndex = nextRows.findIndex((r) => {
        if (r.productId && r.productId === item.product.id) return true;
        const rowCode = r.codigo.trim().toLowerCase();
        if (codeNorm && rowCode) return rowCode === codeNorm;
        // When only one side has a code, use exact description to avoid duplicate rows.
        return descNorm !== '' && r.descripcion.trim().toLowerCase() === descNorm;
      });
    }

    let row: PlanillaRow;
    if (targetIndex >= 0) {
      row = { ...nextRows[targetIndex], productId: item.product.id };
      if (!row.codigo.trim() && productCode) row.codigo = productCode;
      if (!row.descripcion.trim() && productDescription) row.descripcion = productDescription;
    } else {
      row = createEmptyRow(nextRows.length);
      row.productId = item.product.id;
      row.codigo = productCode;
      row.descripcion = productDescription;
    }

    if (item.section === 'retiros') {
      const prevUnid = targetIndex >= 0 ? row.retiros.unid ?? 0 : 0;
      const prevTotal = targetIndex >= 0 ? row.retiros.total ?? 0 : 0;
      row.retiros = {
        unid: round2(prevUnid + qty),
        total: round2(prevTotal + total),
      };
    } else if (item.section === 'existenciaInicial' || item.section === 'inventarioFinal') {
      // These sections represent a stock snapshot, not an additive movement.
      row[item.section] = {
        unid: qty,
        costoUnit: unit,
        costoTotal: total,
      };
    } else {
      const prev = row[item.section];
      const prevUnid = targetIndex >= 0 ? prev.unid ?? 0 : 0;
      const prevTotal = targetIndex >= 0
        ? prev.costoTotal ?? (prev.unid !== null && prev.costoUnit !== null ? round2(prev.unid * prev.costoUnit) : 0)
        : 0;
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

    const precioVenta = 0; // Inventory-only app: never invent a selling price.

    const hasMovementData =
      row.existenciaInicial.unid !== null ||
      row.entradas.unid !== null ||
      row.salidas.unid !== null ||
      row.autoconsumo.unid !== null ||
      row.retiros.unid !== null;

    const calculatedStock = round2(Math.max(0,
      (row.existenciaInicial.unid ?? 0) +
      (row.entradas.unid ?? 0) -
      (row.salidas.unid ?? 0) -
      (row.autoconsumo.unid ?? 0) -
      (row.retiros.unid ?? 0)
    ));

    const stock =
      row.inventarioFinal.unid !== null
        ? round2(Math.max(0, row.inventarioFinal.unid))
        : hasMovementData
          ? calculatedStock
          : 0;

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
      codigo: code, // Preserve source codes; never fabricate an inventory identifier.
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
