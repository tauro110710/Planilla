import {
  CostBasis,
  InventoryProduct,
  PlanillaDocument,
  PlanillaRow,
  ProductEntryBatch,
  RetirosColumn,
  TripleColumn,
} from '../types/planilla';

export function createEmptyTriple(): TripleColumn {
  return { unid: null, costoUnit: null, costoTotal: null };
}

export function createEmptyRetiros(): RetirosColumn {
  return { unid: null, total: null };
}

export function createEmptyRow(index?: number): PlanillaRow {
  const id =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${index ?? 0}`;
  return {
    id,
    codigo: '',
    descripcion: '',
    existenciaInicial: createEmptyTriple(),
    entradas: createEmptyTriple(),
    salidas: createEmptyTriple(),
    autoconsumo: createEmptyTriple(),
    retiros: createEmptyRetiros(),
    inventarioFinal: createEmptyTriple(),
  };
}

export function createEmptyDocument(defaultHeader?: {
  empresa?: string;
  rif?: string;
}): PlanillaDocument {
  return {
    id:
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `doc-${Date.now()}`,
    updatedAt: new Date().toISOString(),
    header: {
      empresa: defaultHeader?.empresa ?? '',
      rif: defaultHeader?.rif ?? '',
      periodoDesde: '',
      periodoHasta: '',
    },
    rows: Array.from({ length: 12 }, (_, idx) => createEmptyRow(idx)),
  };
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Monthly closing stock derived from all movement categories, never from the last saved snapshot. */
export function calculateMonthlyClosingInventory(
  opening: number,
  receipts: number,
  sales: number,
  consumption: number,
  withdrawals: number
): number {
  return round2(opening + receipts - sales - consumption - withdrawals);
}

export function formatNumberVE(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  return new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatUnitsVE(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  const hasDecimals = Math.abs(value - Math.round(value)) > 0.0001;
  return new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value);
}

export function parseFlexibleNumber(raw: string): number | null {
  let cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return null;

  const isParenthesizedNegative = cleaned.startsWith('(') && cleaned.endsWith(')');
  if (isParenthesizedNegative) cleaned = cleaned.slice(1, -1);

  cleaned = cleaned
    .replace(/^(?:USD|US\$|\$|EUR|€|VES|Bs\.?|BsS\.?|Bs\.S\.?)+/i, '')
    .replace(/(?:USD|US\$|\$|EUR|€|VES|Bs\.?|BsS\.?|Bs\.S\.?)+$/i, '');

  if (!cleaned || !/^[+-]?[\d.,]+$/.test(cleaned)) return null;

  const sign = cleaned.startsWith('-') ? -1 : 1;
  const unsigned = cleaned.replace(/^[+-]/, '');
  const commaCount = (unsigned.match(/,/g) ?? []).length;
  const dotCount = (unsigned.match(/\./g) ?? []).length;

  let normalized = unsigned;
  if (commaCount && dotCount) {
    // The last separator is decimal; the other is thousands grouping.
    if (unsigned.lastIndexOf(',') > unsigned.lastIndexOf('.')) {
      const groups = unsigned.split(',');
      if (groups.length !== 2 || !/^\d{1,3}(?:\.\d{3})+$/.test(groups[0]) || !/^\d+$/.test(groups[1])) return null;
      normalized = groups[0].replace(/\./g, '') + '.' + groups[1];
    } else {
      const groups = unsigned.split('.');
      if (groups.length !== 2 || !/^\d{1,3}(?:,\d{3})+$/.test(groups[0]) || !/^\d+$/.test(groups[1])) return null;
      normalized = groups[0].replace(/,/g, '') + '.' + groups[1];
    }
  } else if (commaCount > 1) {
    if (!/^\d{1,3}(?:,\d{3})+$/.test(unsigned)) return null;
    normalized = unsigned.replace(/,/g, '');
  } else if (dotCount > 1) {
    if (!/^\d{1,3}(?:\.\d{3})+$/.test(unsigned)) return null;
    normalized = unsigned.replace(/\./g, '');
  } else if (commaCount === 1) {
    const [whole, decimal] = unsigned.split(',');
    if (!decimal || !/^\d+$/.test(decimal) || (whole && !/^\d+$/.test(whole))) return null;
    normalized = (whole || '0') + '.' + decimal;
  } else if (dotCount === 1) {
    const [whole, decimal] = unsigned.split('.');
    if (!decimal || !/^\d+$/.test(decimal) || (whole && !/^\d+$/.test(whole))) return null;
    // Venezuela commonly uses a dot for grouping when exactly 3 trailing digits (non-zero leading).
    normalized =
      whole && !whole.startsWith('0') && decimal.length === 3 && whole.length <= 3
        ? whole + decimal
        : (whole || '0') + '.' + decimal;
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  return isParenthesizedNegative ? -Math.abs(parsed) : sign * parsed;
}

export function recalculateTripleTotal(col: TripleColumn): TripleColumn {
  if (col.unid !== null && col.costoUnit !== null) {
    if (!Number.isFinite(col.unid) || !Number.isFinite(col.costoUnit) || col.costoUnit < 0) {
      return { ...col, costoTotal: null };
    }
    const total = col.unid * col.costoUnit;
    return {
      ...col,
      costoTotal: Number.isFinite(total) ? round2(total) : null,
    };
  }
  return col;
}

export function computeProductCPP(
  entradas: ProductEntryBatch[],
  fallbackCost: number
): number {
  let totalUnid = 0;
  let totalCosto = 0;

  for (const batch of entradas) {
    if (
      batch &&
      typeof batch.unidades === 'number' && Number.isFinite(batch.unidades) && batch.unidades > 0 &&
      typeof batch.costoUnitario === 'number' && Number.isFinite(batch.costoUnitario) && batch.costoUnitario >= 0
    ) {
      const batchTotal = batch.unidades * batch.costoUnitario;
      if (!Number.isFinite(batchTotal)) continue;
      totalUnid += batch.unidades;
      totalCosto += batchTotal;
    }
  }

  if (totalUnid > 0 && Number.isFinite(totalUnid) && Number.isFinite(totalCosto)) {
    const average = totalCosto / totalUnid;
    if (Number.isFinite(average)) return round2(average);
  }
  return Number.isFinite(fallbackCost) && fallbackCost >= 0 ? round2(fallbackCost) : 0;
}

export function computeWeightedAverageCostFromRow(row: PlanillaRow): number | null {
  const eiU = row.existenciaInicial.unid ?? 0;
  const entU = row.entradas.unid ?? 0;
  const eiUnit = row.existenciaInicial.costoUnit;
  const entUnit = row.entradas.costoUnit;
  const eiTotalRaw =
    row.existenciaInicial.costoTotal ??
    (row.existenciaInicial.unid !== null && eiUnit !== null ? eiU * eiUnit : 0);
  const entTotalRaw =
    row.entradas.costoTotal ??
    (row.entradas.unid !== null && entUnit !== null ? entU * entUnit : 0);
  const eiTot = Number.isFinite(eiTotalRaw) ? eiTotalRaw : 0;
  const entTot = Number.isFinite(entTotalRaw) ? entTotalRaw : 0;

  const validEiUnits = Number.isFinite(eiU) && eiU > 0 ? eiU : 0;
  const validEntUnits = Number.isFinite(entU) && entU > 0 ? entU : 0;
  const totalAvailableUnits = validEiUnits + validEntUnits;
  const totalCost = eiTot + entTot;
  if (totalAvailableUnits > 0 && Number.isFinite(totalAvailableUnits) && Number.isFinite(totalCost) && totalCost >= 0) {
    const average = totalCost / totalAvailableUnits;
    if (Number.isFinite(average)) return round2(average);
  }
  if (typeof entUnit === 'number' && Number.isFinite(entUnit) && entUnit >= 0) return entUnit;
  if (typeof eiUnit === 'number' && Number.isFinite(eiUnit) && eiUnit >= 0) return eiUnit;
  return null;
}

export function findMatchingProduct(
  row: PlanillaRow,
  products: InventoryProduct[]
): InventoryProduct | undefined {
  if (row.productId) {
    const byId = products.find((p) => p.id === row.productId && !p.conversionPendiente && p.costoMoneda !== 'USD');
    if (byId) return byId;
  }
  const codeNorm = row.codigo.trim().toLowerCase();
  const descNorm = row.descripcion.trim().toLowerCase();
  if (!codeNorm && !descNorm) return undefined;

  return products.find((p) => {
    if (p.conversionPendiente || p.costoMoneda === 'USD') return false;
    const productCode = p.codigo.trim().toLowerCase();
    if (codeNorm && productCode) return productCode === codeNorm;
    // Do not use description as a fallback if either side has a code.
    if (codeNorm || productCode) return false;
    return descNorm !== '' && p.descripcion.trim().toLowerCase() === descNorm;
  });
}

export function recalculateInventarioFinal(
  row: PlanillaRow,
  costBasis: CostBasis = 'cpp',
  linkedProduct?: InventoryProduct
): PlanillaRow {
  const eiU = row.existenciaInicial.unid ?? 0;
  const entU = row.entradas.unid ?? 0;
  const salU = row.salidas.unid ?? 0;
  const autU = row.autoconsumo.unid ?? 0;
  const retU = row.retiros.unid ?? 0;

  const hasAnyMovement =
    row.existenciaInicial.unid !== null ||
    row.entradas.unid !== null ||
    row.salidas.unid !== null ||
    row.autoconsumo.unid !== null ||
    row.retiros.unid !== null;

  if (!hasAnyMovement) return row;

  // Inventory is a real balance: discrepancies must remain visible instead of being hidden by clamping.
  // Positive quantities are assumed for receipts and negative quantities for stock are allowed only as the computed result.
  const availableUnits = round2(eiU + entU);
  const requestedOutgoing = round2(Math.max(0, salU) + Math.max(0, autU) + Math.max(0, retU));
  const finalUnid = round2(availableUnits - requestedOutgoing);
  const rowCmp = computeWeightedAverageCostFromRow(row);

  let effectiveUnitCost: number | null = null;
  if (linkedProduct) {
    effectiveUnitCost =
      costBasis === 'cpp'
        ? linkedProduct.cpp > 0
          ? linkedProduct.cpp
          : rowCmp ?? linkedProduct.costoUnit
        : linkedProduct.costoUnit;
  } else if (costBasis === 'cpp') {
    effectiveUnitCost = rowCmp;
  } else {
    effectiveUnitCost =
      row.entradas.costoUnit ??
      row.existenciaInicial.costoUnit ??
      row.salidas.costoUnit ??
      row.inventarioFinal.costoUnit;
  }

  let nextSalidas = row.salidas;
  let nextAutoconsumo = row.autoconsumo;
  let nextRetiros = row.retiros;

  if (effectiveUnitCost !== null) {
    if (row.salidas.unid !== null) {
      nextSalidas = {
        unid: row.salidas.unid,
        costoUnit: effectiveUnitCost,
        costoTotal: round2(row.salidas.unid * effectiveUnitCost),
      };
    }
    if (row.autoconsumo.unid !== null) {
      nextAutoconsumo = {
        unid: row.autoconsumo.unid,
        costoUnit: effectiveUnitCost,
        costoTotal: round2(row.autoconsumo.unid * effectiveUnitCost),
      };
    }
    if (row.retiros.unid !== null) {
      nextRetiros = {
        unid: row.retiros.unid,
        total: round2(row.retiros.unid * effectiveUnitCost),
      };
    }
  }

  const finalCostoUnit =
    effectiveUnitCost ?? row.inventarioFinal.costoUnit ?? nextSalidas.costoUnit;
  const finalCostoTotal =
    finalCostoUnit !== null
      ? round2(finalUnid * finalCostoUnit)
      : row.inventarioFinal.costoTotal;

  return {
    ...row,
    salidas: nextSalidas,
    autoconsumo: nextAutoconsumo,
    retiros: nextRetiros,
    inventarioFinal: {
      unid: finalUnid,
      costoUnit: finalCostoUnit,
      costoTotal: finalCostoTotal,
    },
  };
}

export function syncPlanillaWithCostBasis(
  rows: PlanillaRow[],
  products: InventoryProduct[],
  costBasis: CostBasis
): PlanillaRow[] {
  return rows.map((row) => {
    if (!rowHasData(row)) return row;
    const linked = findMatchingProduct(row, products);

    // If linked to an inventory product, update outgoing/final/initial costs strictly per costBasis
    let updatedRow: PlanillaRow = { ...row };
    if (linked) {
      const targetCost = costBasis === 'cpp' ? linked.cpp : linked.costoUnit;

      if (updatedRow.existenciaInicial.unid !== null) {
        updatedRow.existenciaInicial = {
          unid: updatedRow.existenciaInicial.unid,
          costoUnit: targetCost,
          costoTotal: round2(updatedRow.existenciaInicial.unid * targetCost),
        };
      }
      if (updatedRow.salidas.unid !== null) {
        updatedRow.salidas = {
          unid: updatedRow.salidas.unid,
          costoUnit: targetCost,
          costoTotal: round2(updatedRow.salidas.unid * targetCost),
        };
      }
      if (updatedRow.autoconsumo.unid !== null) {
        updatedRow.autoconsumo = {
          unid: updatedRow.autoconsumo.unid,
          costoUnit: targetCost,
          costoTotal: round2(updatedRow.autoconsumo.unid * targetCost),
        };
      }
      if (updatedRow.retiros.unid !== null) {
        updatedRow.retiros = {
          unid: updatedRow.retiros.unid,
          total: round2(updatedRow.retiros.unid * targetCost),
        };
      }
      if (updatedRow.inventarioFinal.unid !== null) {
        updatedRow.inventarioFinal = {
          unid: updatedRow.inventarioFinal.unid,
          costoUnit: targetCost,
          costoTotal: round2(updatedRow.inventarioFinal.unid * targetCost),
        };
      }
      return updatedRow;
    }

    // For unlinked rows, recalculate via row values
    return recalculateInventarioFinal(updatedRow, costBasis);
  });
}

export function recalculateRowWithMethod(
  row: PlanillaRow,
  costBasis: CostBasis,
  products: InventoryProduct[] = []
): PlanillaRow {
  const withTriples: PlanillaRow = {
    ...row,
    existenciaInicial: recalculateTripleTotal(row.existenciaInicial),
    entradas: recalculateTripleTotal(row.entradas),
    salidas: recalculateTripleTotal(row.salidas),
    autoconsumo: recalculateTripleTotal(row.autoconsumo),
    inventarioFinal: recalculateTripleTotal(row.inventarioFinal),
  };
  const linked = findMatchingProduct(withTriples, products);
  return recalculateInventarioFinal(withTriples, costBasis, linked);
}

export interface PlanillaTotals {
  existenciaInicial: { unid: number; costoTotal: number };
  entradas: { unid: number; costoTotal: number };
  salidas: { unid: number; costoTotal: number };
  autoconsumo: { unid: number; costoTotal: number };
  retiros: { unid: number; total: number };
  inventarioFinal: { unid: number; costoTotal: number };
}

export function computePlanillaTotals(rows: PlanillaRow[]): PlanillaTotals {
  const finiteOrZero = (value: number | null | undefined) =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const valueOfTriple = (col: TripleColumn) => {
    if (typeof col.costoTotal === 'number' && Number.isFinite(col.costoTotal) && col.costoTotal >= 0) {
      return col.costoTotal;
    }
    if (typeof col.unid === 'number' && Number.isFinite(col.unid) &&
        typeof col.costoUnit === 'number' && Number.isFinite(col.costoUnit) && col.costoUnit >= 0) {
      const derived = Math.abs(col.unid) * col.costoUnit;
      return Number.isFinite(derived) ? round2(derived) : 0;
    }
    return 0;
  };
  const safeAdd = (left: number, right: number) => {
    const sum = left + right;
    return Number.isFinite(sum) ? sum : left;
  };
  return rows.reduce<PlanillaTotals>(
    (acc, row) => {
      acc.existenciaInicial.unid = safeAdd(acc.existenciaInicial.unid, finiteOrZero(row.existenciaInicial.unid));
      acc.existenciaInicial.costoTotal = safeAdd(acc.existenciaInicial.costoTotal, valueOfTriple(row.existenciaInicial));
      acc.entradas.unid = safeAdd(acc.entradas.unid, finiteOrZero(row.entradas.unid));
      acc.entradas.costoTotal = safeAdd(acc.entradas.costoTotal, valueOfTriple(row.entradas));
      acc.salidas.unid = safeAdd(acc.salidas.unid, finiteOrZero(row.salidas.unid));
      acc.salidas.costoTotal = safeAdd(acc.salidas.costoTotal, valueOfTriple(row.salidas));
      acc.autoconsumo.unid = safeAdd(acc.autoconsumo.unid, finiteOrZero(row.autoconsumo.unid));
      acc.autoconsumo.costoTotal = safeAdd(acc.autoconsumo.costoTotal, valueOfTriple(row.autoconsumo));
      acc.retiros.unid = safeAdd(acc.retiros.unid, finiteOrZero(row.retiros.unid));
      acc.retiros.total = safeAdd(acc.retiros.total, finiteOrZero(row.retiros.total));
      acc.inventarioFinal.unid = safeAdd(acc.inventarioFinal.unid, finiteOrZero(row.inventarioFinal.unid));
      acc.inventarioFinal.costoTotal = safeAdd(acc.inventarioFinal.costoTotal, valueOfTriple(row.inventarioFinal));
      return acc;
    },
    {
      existenciaInicial: { unid: 0, costoTotal: 0 },
      entradas: { unid: 0, costoTotal: 0 },
      salidas: { unid: 0, costoTotal: 0 },
      autoconsumo: { unid: 0, costoTotal: 0 },
      retiros: { unid: 0, total: 0 },
      inventarioFinal: { unid: 0, costoTotal: 0 },
    }
  );
}

export function rowHasData(row: PlanillaRow): boolean {
  return Boolean(
    row.codigo.trim() ||
      row.descripcion.trim() ||
      row.existenciaInicial.unid !== null ||
      row.existenciaInicial.costoUnit !== null ||
      row.existenciaInicial.costoTotal !== null ||
      row.entradas.unid !== null ||
      row.entradas.costoUnit !== null ||
      row.entradas.costoTotal !== null ||
      row.salidas.unid !== null ||
      row.salidas.costoUnit !== null ||
      row.salidas.costoTotal !== null ||
      row.autoconsumo.unid !== null ||
      row.autoconsumo.costoUnit !== null ||
      row.autoconsumo.costoTotal !== null ||
      row.retiros.unid !== null ||
      row.retiros.total !== null ||
      row.inventarioFinal.unid !== null ||
      row.inventarioFinal.costoUnit !== null ||
      row.inventarioFinal.costoTotal !== null
  );
}

export function getTripleMismatch(col: TripleColumn): boolean {
  if (col.unid === null || col.costoUnit === null || col.costoTotal === null) return false;
  if (![col.unid, col.costoUnit, col.costoTotal].every((value) => Number.isFinite(value)) ||
      col.costoUnit < 0 || col.costoTotal < 0) return true;
  const product = col.unid * col.costoUnit;
  if (!Number.isFinite(product)) return true;
  const expected = round2(product);
  return Math.abs(expected - col.costoTotal) > 0.05;
}

export interface MonthlyCostValuationInput {
  openingUnits: number;
  openingUnitCost: number;
  receiptUnits: number;
  receiptValue: number;
  closingUnits: number;
  outgoingUnits: number;
  referenceUnitCost: number;
}

export interface MonthlyCostValuation {
  unitCost: number;
  cppUnitCost: number | null;
  initialValue: number;
  outgoingValue: number;
  closingValue: number;
  usedReferenceFallback: boolean;
}

/**
 * Values a monthly consolidated row without mutating its source documents.
 * CPP uses opening inventory value plus the period's receipts, divided by
 * available units. Reference-cost mode uses the supplied current reference.
 */
export function calculateMonthlyCostValuation(
  input: MonthlyCostValuationInput,
  costBasis: CostBasis
): MonthlyCostValuation {
  const safe = (value: number) => Number.isFinite(value) ? value : 0;
  const openingUnits = Math.max(0, safe(input.openingUnits));
  const receiptUnits = Math.max(0, safe(input.receiptUnits));
  const openingUnitCost = Math.max(0, safe(input.openingUnitCost));
  const receiptValue = Math.max(0, safe(input.receiptValue));
  const referenceUnitCost = Math.max(0, safe(input.referenceUnitCost));
  const availableUnits = openingUnits + receiptUnits;
  const availableValue = round2(openingUnits * openingUnitCost + receiptValue);
  const cppUnitCost =
    availableUnits > 0 && Number.isFinite(availableValue)
      ? availableValue / availableUnits
      : null;
  const usedReferenceFallback = costBasis === 'cpp' && cppUnitCost === null;
  const unitCost = costBasis === 'cpp'
    ? (cppUnitCost ?? referenceUnitCost)
    : referenceUnitCost;
  const initialUnitCost = costBasis === 'cpp' ? openingUnitCost : referenceUnitCost;

  return {
    unitCost,
    cppUnitCost,
    initialValue: round2(openingUnits * initialUnitCost),
    outgoingValue: round2(Math.max(0, safe(input.outgoingUnits)) * unitCost),
    closingValue: round2(safe(input.closingUnits) * unitCost),
    usedReferenceFallback,
  };
}

