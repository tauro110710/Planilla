import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CostBasis, InventoryProduct, PlanillaDocument, PlanillaRow } from '../types/planilla';
import {
  calculateMonthlyClosingInventory,
  calculateMonthlyCostValuation,
  formatNumberVE,
  formatUnitsVE,
  rowHasData,
  round2,
} from '../utils/calculations';
import {
  calculateInventoryLedgerMonth,
  InventoryLedgerBaseline as LedgerBaseline,
  InventoryLedgerMovement as LedgerMovement,
  InventoryLedgerMonthSummary as LedgerMonthRow,
} from '../utils/inventoryLedger';

type Props = { savedDocs: PlanillaDocument[]; products: InventoryProduct[] };
type LedgerSnapshot = { baselines: LedgerBaseline[]; movements: LedgerMovement[] };
type Aggregate = {
  productId?: string;
  codigo: string;
  descripcion: string;
  inicial: number;
  initialUnitCost: number;
  entradas: number;
  entradasValor: number;
  cppReceiptUnits: number;
  cppReceiptValue: number;
  salidas: number;
  autoconsumo: number;
  retiros: number;
  final: number;
  recordedFinal: number;
  referenceUnitCost: number;
  adjustmentsOut: number;
  ledgerOnly: boolean;
  movementCount: number;
  firstDate: string;
  lastDate: string;
};
type ValuedAggregate = Aggregate & {
  initialValue: number;
  salidasValor: number;
  autoconsumoValor: number;
  retirosValor: number;
  finalValor: number;
  valuationUnitCost: number;
  cppUnitCost: number | null;
  usedReferenceFallback: boolean;
};

const toISO = (date: string) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const match = date.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return match ? match[3] + '-' + match[2] + '-' + match[1] : '';
};
const asNumber = (value: number | null | undefined) =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;
const validCost = (value: number | null | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const unitCostOf = (row: PlanillaRow['existenciaInicial']) =>
  validCost(row.costoUnit) ??
  (row.unid !== null && row.unid > 0 && validCost(row.costoTotal) !== null
    ? (row.costoTotal as number) / row.unid
    : null);
const totalCostOf = (row: PlanillaRow['entradas']) =>
  validCost(row.costoTotal) ??
  (row.unid !== null && validCost(row.costoUnit) !== null
    ? round2(Math.max(0, row.unid) * (row.costoUnit as number))
    : 0);
const monthBounds = (month: string) => ({
  start: month + '-01',
  end: month + '-' + String(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()).padStart(2, '0'),
});
const emptyAggregate = (codigo: string, descripcion: string, firstDate: string, lastDate: string): Aggregate => ({
  codigo, descripcion, inicial: 0, initialUnitCost: 0, entradas: 0, entradasValor: 0,
  cppReceiptUnits: 0, cppReceiptValue: 0, salidas: 0, autoconsumo: 0, retiros: 0,
  final: 0, recordedFinal: 0, referenceUnitCost: 0, adjustmentsOut: 0,
  ledgerOnly: false, movementCount: 0, firstDate, lastDate,
});

export const MonthlyReportView: React.FC<Props> = ({ savedDocs, products }) => {
  const [ledger, setLedger] = useState<LedgerSnapshot>({ baselines: [], movements: [] });
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [costBasis, setCostBasis] = useState<CostBasis>('cpp');
  const [articleFilter, setArticleFilter] = useState<'movements' | 'stock' | 'all'>('movements');

  useEffect(() => {
    window.planillaDesktop?.ledgerList()
      .then(setLedger)
      .catch(() => setLedger({ baselines: [], movements: [] }));
  }, []);

  const docs = useMemo(() => {
    const bounds = monthBounds(month);
    return savedDocs
      .filter((doc) => {
        const start = toISO(doc.header.periodoDesde || doc.header.periodoHasta);
        const end = toISO(doc.header.periodoHasta || doc.header.periodoDesde) || start;
        return Boolean(start && end && start <= bounds.end && end >= bounds.start);
      })
      .sort((a, b) => toISO(a.header.periodoDesde || '').localeCompare(toISO(b.header.periodoDesde || '')));
  }, [savedDocs, month]);

  const priorClosings = useMemo(() => {
    const year = Number(month.slice(0, 4));
    const monthNumber = Number(month.slice(5, 7));
    const previousMonth = monthNumber === 1 ? String(year - 1) + '-12' : String(year) + '-' + String(monthNumber - 1).padStart(2, '0');
    const candidates = savedDocs
      .map((doc) => ({ doc, end: toISO(doc.header.periodoHasta || doc.header.periodoDesde) }))
      .filter((item) => item.end && item.end.slice(0, 7) === previousMonth)
      .sort((a, b) => a.end.localeCompare(b.end));
    const result = new Map<string, { units: number; unitCost: number }>();
    candidates.forEach(({ doc }) => doc.rows.filter(rowHasData).forEach((row) => {
      const key = row.codigo.trim().toLocaleLowerCase('es') || row.descripcion.trim().toLocaleLowerCase('es');
      if (!key || row.inventarioFinal.unid === null) return;
      result.set(key, { units: asNumber(row.inventarioFinal.unid), unitCost: unitCostOf(row.inventarioFinal) ?? 0 });
    }));
    return result;
  }, [savedDocs, month]);

  // Older purchase-entry records may exist in the product's acquisition history without a
  // matching normalized Kardex movement (e.g. legacy "Entrada por Compra" operations).
  // Project them into the report as receipts, while avoiding duplicate ledger-linked batches.
  const reportLedgerMovements = useMemo<LedgerMovement[]>(() => {
    const normalized = [...ledger.movements];
    const knownMovementIds = new Set(normalized.map((movement) => movement.id));
    products.forEach((product) => {
      const baseline = ledger.baselines.find((item) => item.product_id === product.id);
      if (!baseline || !Array.isArray(product.entradas)) return;
      product.entradas.forEach((entry, index) => {
        const date = toISO(entry.fecha || '');
        const quantity = asNumber(entry.unidades);
        const unitCost = asNumber(entry.costoUnitario);
        const rawId = String(entry.id || '');
        if (!date || date < baseline.start_date || quantity <= 0 || unitCost < 0 || rawId.startsWith('opening-')) return;
        const linkedMovementId = rawId.startsWith('purchase-') ? rawId.slice('purchase-'.length) : rawId;
        if (linkedMovementId && knownMovementIds.has(linkedMovementId)) return;
        // If an older batch has no stable operation ID, match an existing receipt by its
        // exact date/quantity/cost to avoid counting the same purchase twice.
        if (!linkedMovementId && normalized.some((movement) =>
          movement.product_id === product.id && movement.movement_type === 'receipt' &&
          movement.movement_date === date && movement.quantity === quantity && movement.unit_cost === unitCost)) return;
        const movementId = linkedMovementId || 'legacy-purchase-' + product.id + '-' + date + '-' + index;
        if (knownMovementIds.has(movementId)) return;
        normalized.push({
          id: movementId,
          product_id: product.id,
          movement_date: date,
          movement_type: 'receipt',
          quantity,
          unit_cost: unitCost,
          note: entry.nota || 'Entrada por compra recuperada del historial del producto',
          source_document: 'Historial de compras del inventario',
        });
        knownMovementIds.add(movementId);
      });
    });
    return normalized;
  }, [ledger, products]);

  const ledgerRows = useMemo(
    () => ledger.baselines
      .map((baseline) => calculateInventoryLedgerMonth(baseline, reportLedgerMovements, month))
      .filter((row): row is LedgerMonthRow => row !== null)
      .sort((a, b) => a.product_description.localeCompare(b.product_description)),
    [ledger, reportLedgerMovements, month],
  );

  const rows = useMemo<ValuedAggregate[]>(() => {
    const map = new Map<string, Aggregate>();

    docs.forEach((doc) => doc.rows.filter(rowHasData).forEach((row) => {
      const key = row.codigo.trim().toLocaleLowerCase('es') || row.descripcion.trim().toLocaleLowerCase('es');
      if (!key) return;
      let aggregate = map.get(key);
      if (!aggregate) {
        aggregate = emptyAggregate(row.codigo, row.descripcion, doc.header.periodoDesde || '', doc.header.periodoHasta || doc.header.periodoDesde || '');
        aggregate.productId = row.productId;
        const priorClose = priorClosings.get(key);
        aggregate.inicial = priorClose ? priorClose.units : asNumber(row.existenciaInicial.unid);
        aggregate.initialUnitCost = priorClose ? priorClose.unitCost : (unitCostOf(row.existenciaInicial) ?? 0);
        aggregate.referenceUnitCost = aggregate.initialUnitCost;
      }
      const receiptUnits = Math.max(0, asNumber(row.entradas.unid));
      const receiptValue = totalCostOf(row.entradas);
      aggregate.entradas += asNumber(row.entradas.unid);
      aggregate.entradasValor += receiptValue;
      aggregate.cppReceiptUnits += receiptUnits;
      aggregate.cppReceiptValue += receiptValue;
      aggregate.salidas += asNumber(row.salidas.unid);
      aggregate.autoconsumo += asNumber(row.autoconsumo.unid);
      aggregate.retiros += asNumber(row.retiros.unid);
      if ([row.entradas.unid, row.salidas.unid, row.autoconsumo.unid, row.retiros.unid].some((value) => Math.abs(asNumber(value)) > 0)) aggregate.movementCount += 1;
      const receiptUnitCost = unitCostOf(row.entradas);
      if (receiptUnitCost !== null) aggregate.referenceUnitCost = receiptUnitCost;
      aggregate.recordedFinal = asNumber(row.inventarioFinal.unid);
      aggregate.final = aggregate.recordedFinal;
      aggregate.lastDate = doc.header.periodoHasta || doc.header.periodoDesde || aggregate.lastDate;
      map.set(key, aggregate);
    }));

    const aliases = new Map<string, string>();
    for (const [key, row] of map) {
      if (row.codigo.trim()) aliases.set('code:' + row.codigo.trim().toLocaleLowerCase('es'), key);
    }

    ledgerRows.forEach((ledgerRow) => {
      const productKey = 'product:' + ledgerRow.product_id;
      const codeKey = ledgerRow.product_code.trim()
        ? 'code:' + ledgerRow.product_code.trim().toLocaleLowerCase('es')
        : '';
      const baseline = ledger.baselines.find((item) => item.product_id === ledgerRow.product_id);
      if (!baseline) return;
      const movements = ledger.movements.filter((item) => item.product_id === ledgerRow.product_id);
      const bounds = monthBounds(month);
      const prior = movements.filter((item) => item.movement_date >= baseline.start_date && item.movement_date < bounds.start);
      const current = movements.filter((item) => item.movement_date >= bounds.start && item.movement_date <= bounds.end);
      let weightedUnits = baseline.opening_quantity;
      let weightedValue = baseline.opening_quantity * baseline.unit_cost;
      prior.forEach((item) => {
        if (item.movement_type === 'receipt' || item.movement_type === 'adjustment_in') {
          weightedUnits += item.quantity;
          weightedValue += item.quantity * item.unit_cost;
        } else {
          const average = weightedUnits > 0 ? weightedValue / weightedUnits : baseline.unit_cost;
          weightedUnits -= item.quantity;
          weightedValue -= item.quantity * average;
        }
      });
      const openingUnitCost = weightedUnits > 0 ? weightedValue / weightedUnits : baseline.unit_cost;
      const latestReceipt = current.filter((item) => item.movement_type === 'receipt' || item.movement_type === 'adjustment_in').at(-1);
      const existingKey = map.has(productKey) ? productKey : (codeKey ? aliases.get(codeKey) : undefined);
      const aggregate = existingKey
        ? map.get(existingKey)!
        : emptyAggregate(ledgerRow.product_code, ledgerRow.product_description, baseline.start_date, bounds.end);
      aggregate.productId = ledgerRow.product_id;
      aggregate.ledgerOnly = !existingKey;
      aggregate.movementCount = Math.max(aggregate.movementCount, ledgerRow.movementCount);
      aggregate.inicial = ledgerRow.opening;
      aggregate.initialUnitCost = openingUnitCost;
      aggregate.referenceUnitCost = latestReceipt?.unit_cost ?? openingUnitCost;
      aggregate.entradas = ledgerRow.receipt;
      aggregate.salidas = ledgerRow.sale;
      aggregate.autoconsumo = ledgerRow.consumption;
      aggregate.retiros = ledgerRow.withdrawal;
      aggregate.adjustmentsOut = ledgerRow.adjustmentOut;
      aggregate.cppReceiptUnits = ledgerRow.receipt + ledgerRow.adjustmentIn;
      aggregate.cppReceiptValue = current
        .filter((item) => item.movement_type === 'receipt' || item.movement_type === 'adjustment_in')
        .reduce((sum, item) => sum + item.quantity * item.unit_cost, 0);
      aggregate.entradasValor = current
        .filter((item) => item.movement_type === 'receipt')
        .reduce((sum, item) => sum + item.quantity * item.unit_cost, 0);
      aggregate.final = ledgerRow.closing;
      aggregate.recordedFinal = ledgerRow.closing;
      if (!existingKey) {
        map.set(productKey, aggregate);
        if (codeKey) aliases.set(codeKey, productKey);
      }
    });

    products.forEach((product) => {
      const productKey = 'product:' + product.id;
      const codeKey = product.codigo.trim() ? 'code:' + product.codigo.trim().toLocaleLowerCase('es') : '';
      if (map.has(productKey) || (codeKey && aliases.has(codeKey))) return;
      const aggregate = emptyAggregate(product.codigo, product.descripcion, monthBounds(month).start, monthBounds(month).end);
      aggregate.productId = product.id;
      const priorKey = product.codigo.trim().toLocaleLowerCase('es') || product.descripcion.trim().toLocaleLowerCase('es');
      const priorClose = priorClosings.get(priorKey);
      if (priorClose) {
        aggregate.inicial = priorClose.units;
        aggregate.initialUnitCost = priorClose.unitCost;
        aggregate.referenceUnitCost = priorClose.unitCost;
        aggregate.final = priorClose.units;
        aggregate.recordedFinal = priorClose.units;
      }
      map.set(productKey, aggregate);
      if (codeKey) aliases.set(codeKey, productKey);
    });

    return [...map.values()].map((aggregate) => {
      const linkedProduct = products.find((product) =>
        !product.conversionPendiente &&
        product.costoMoneda !== 'USD' &&
        ((aggregate.productId && product.id === aggregate.productId) ||
          (aggregate.codigo.trim() && product.codigo.trim().toLocaleLowerCase('es') === aggregate.codigo.trim().toLocaleLowerCase('es')) ||
          (!aggregate.codigo.trim() && !product.codigo.trim() && product.descripcion.trim().toLocaleLowerCase('es') === aggregate.descripcion.trim().toLocaleLowerCase('es'))),
      );
      const referenceUnitCost = validCost(linkedProduct?.costoUnit) ?? aggregate.referenceUnitCost ?? aggregate.initialUnitCost;
      const finalUnits = aggregate.ledgerOnly
        ? aggregate.final
        : calculateMonthlyClosingInventory(
          aggregate.inicial,
          aggregate.entradas,
          aggregate.salidas,
          aggregate.autoconsumo,
          aggregate.retiros,
        );
      const valuation = calculateMonthlyCostValuation({
        openingUnits: aggregate.inicial,
        openingUnitCost: aggregate.initialUnitCost,
        receiptUnits: aggregate.cppReceiptUnits,
        receiptValue: aggregate.cppReceiptValue,
        closingUnits: finalUnits,
        outgoingUnits: aggregate.salidas + aggregate.autoconsumo + aggregate.retiros + aggregate.adjustmentsOut,
        referenceUnitCost,
      }, costBasis);
      const unitCost = valuation.unitCost;
      return {
        ...aggregate,
        final: finalUnits,
        referenceUnitCost,
        initialValue: valuation.initialValue,
        salidasValor: round2(aggregate.salidas * unitCost),
        autoconsumoValor: round2(aggregate.autoconsumo * unitCost),
        retirosValor: round2(aggregate.retiros * unitCost),
        finalValor: valuation.closingValue,
        valuationUnitCost: unitCost,
        cppUnitCost: valuation.cppUnitCost,
        usedReferenceFallback: valuation.usedReferenceFallback,
      };
    }).sort((a, b) => a.descripcion.localeCompare(b.descripcion));
  }, [docs, ledgerRows, ledger, month, products, costBasis, priorClosings]);

  const company = docs[0]?.header.empresa || '';
  const discrepancyRows = rows.filter((row) => !row.ledgerOnly && Math.abs(row.final - row.recordedFinal) > 0.01);
  const spanningDocs = docs.filter((doc) => {
    const start = toISO(doc.header.periodoDesde || doc.header.periodoHasta);
    const end = toISO(doc.header.periodoHasta || doc.header.periodoDesde) || start;
    return Boolean(start && end && (start.slice(0, 7) !== month || end.slice(0, 7) !== month));
  });
  const methodLabel = costBasis === 'cpp' ? 'CPP · Costo Promedio Ponderado' : 'Costo de referencia · Precio de costo';
  const methodShort = costBasis === 'cpp' ? 'CPP' : 'Costo de referencia';
  const displayRows = rows.filter((row) => articleFilter === 'all' || (articleFilter === 'stock' ? row.inicial > 0 || row.final > 0 : row.movementCount > 0 || Math.abs(row.entradas) > 0 || Math.abs(row.salidas) > 0 || Math.abs(row.autoconsumo) > 0 || Math.abs(row.retiros) > 0 || Math.abs(row.adjustmentsOut) > 0));
  const displayLedgerRows = ledgerRows.filter((row) => articleFilter === 'all' || (articleFilter === 'stock' ? row.opening > 0 || row.closing > 0 : row.movementCount > 0 || row.receipt > 0 || row.sale > 0 || row.consumption > 0 || row.withdrawal > 0 || row.adjustmentIn > 0 || row.adjustmentOut > 0));
  const fallbackRows = displayRows.filter((row) => row.usedReferenceFallback);
  const fmt = (value: number) => formatNumberVE(value);

  const exportXlsx = async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Planilla 177 SENIAT';
    const sheet = workbook.addWorksheet('Consolidado mensual');
    sheet.addRow(['REPORTE MENSUAL CONSOLIDADO - ART. 177 SENIAT']);
    sheet.addRow(['Empresa', company]);
    sheet.addRow(['Mes', month]);
    sheet.addRow(['Criterio de valoración', methodLabel]);
    sheet.addRow(['Planillas incluidas', docs.length]);
    sheet.addRow([]);
    sheet.addRow([
      'Código', 'Descripción', 'Exist. Inicial (unid)', 'Entradas (unid)', 'Salidas (unid)',
      'Autoconsumo (unid)', 'Retiros (unid)', 'Inv. Final (unid)', 'Val. Inicial',
      'Val. Entradas', 'Val. Salidas', 'Val. Autoconsumo', 'Val. Retiros', 'Val. Final',
    ]);
    displayRows.forEach((row) => sheet.addRow([
      row.codigo, row.descripcion, row.inicial, row.entradas, row.salidas, row.autoconsumo,
      row.retiros, row.final, row.initialValue, row.entradasValor, row.salidasValor,
      row.autoconsumoValor, row.retirosValor, row.finalValor,
    ]));
    sheet.columns.forEach((column) => { column.width = 18; });
    sheet.getColumn(2).width = 36;
    sheet.getRow(1).font = { bold: true, size: 14 };
    sheet.getRow(7).font = { bold: true };
    sheet.views = [{ state: 'frozen', ySplit: 7 }];

    const kardex = workbook.addWorksheet('Kardex mensual');
    kardex.addRow(['KARDEX CRONOLÓGICO · CONSOLIDADO MENSUAL']);
    kardex.addRow(['Criterio mostrado en el consolidado', methodLabel]);
    kardex.addRow(['Mes', month]);
    kardex.addRow([]);
    kardex.addRow(['Código', 'Artículo', 'Saldo inicial', 'Entradas', 'Ventas/Salidas', 'Autoconsumo', 'Retiros', 'Ajustes +', 'Ajustes -', 'Saldo cierre', 'Movimientos']);
    displayLedgerRows.forEach((row) => kardex.addRow([
      row.product_code, row.product_description, row.opening, row.receipt, row.sale,
      row.consumption, row.withdrawal, row.adjustmentIn, row.adjustmentOut, row.closing, row.movementCount,
    ]));
    kardex.columns.forEach((column) => { column.width = 18; });
    kardex.getColumn(2).width = 38;
    kardex.getRow(5).font = { bold: true };
    kardex.views = [{ state: 'frozen', ySplit: 5 }];

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'Reporte-Mensual-177-' + month + '-' + (costBasis === 'cpp' ? 'CPP' : 'Costo-Referencia') + '.xlsx';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const exportPdf = () => {
    const pdf = new jsPDF({ orientation: 'landscape', format: 'letter' });
    pdf.setFontSize(14);
    pdf.text('REPORTE MENSUAL CONSOLIDADO - ART. 177 SENIAT', 8, 12);
    pdf.setFontSize(9);
    pdf.text('Empresa: ' + company + ' | Mes: ' + month + ' | Planillas: ' + docs.length, 8, 19);
    pdf.text('Criterio de valoración: ' + methodLabel, 8, 24);
    autoTable(pdf, {
      startY: 29,
      head: [[
        'Código', 'Descripción', 'Exist. Inicial', 'Entradas', 'Salidas', 'Autoconsumo',
        'Retiros', 'Inv. Final', 'Val. Inicial', 'Val. Entradas', 'Val. Salidas',
        'Val. Autocons.', 'Val. Retiros', 'Val. Final',
      ]],
      body: displayRows.map((row) => [
        row.codigo, row.descripcion, formatUnitsVE(row.inicial), formatUnitsVE(row.entradas),
        formatUnitsVE(row.salidas), formatUnitsVE(row.autoconsumo), formatUnitsVE(row.retiros),
        formatUnitsVE(row.final), fmt(row.initialValue), fmt(row.entradasValor), fmt(row.salidasValor),
        fmt(row.autoconsumoValor), fmt(row.retirosValor), fmt(row.finalValor),
      ]),
      styles: { fontSize: 5.7, cellPadding: 1.1 },
      headStyles: { fontSize: 5.7 },
      margin: 6,
    });
    if (ledgerRows.length) {
      pdf.addPage('landscape');
      pdf.setFontSize(13);
      pdf.text('KARDEX CRONOLÓGICO · ' + month, 8, 12);
      pdf.setFontSize(8);
      pdf.text('Criterio del consolidado: ' + methodLabel, 8, 18);
      autoTable(pdf, {
        startY: 23,
        head: [['Código', 'Artículo', 'Saldo inicial', 'Entradas', 'Ventas', 'Autoconsumo', 'Retiros', 'Ajustes +', 'Ajustes -', 'Saldo cierre']],
        body: displayLedgerRows.map((row) => [
          row.product_code, row.product_description, formatUnitsVE(row.opening), formatUnitsVE(row.receipt),
          formatUnitsVE(row.sale), formatUnitsVE(row.consumption), formatUnitsVE(row.withdrawal),
          formatUnitsVE(row.adjustmentIn), formatUnitsVE(row.adjustmentOut), formatUnitsVE(row.closing),
        ]),
        styles: { fontSize: 7, cellPadding: 1.5 },
        margin: 6,
      });
    }
    pdf.save('Reporte-Mensual-177-' + month + '-' + (costBasis === 'cpp' ? 'CPP' : 'Costo-Referencia') + '.pdf');
  };

  return (
    <div className="bg-white border border-slate-200 p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap justify-between gap-3 items-end">
        <div>
          <h1 className="text-lg font-bold text-[#12304a]">Reporte Mensual Consolidado</h1>
          <p className="text-sm text-slate-600">Combina las planillas guardadas con el Kardex cronológico, sin modificar los documentos de origen.</p>
        </div>
        <div className="flex flex-wrap gap-2 items-end">
          <label className="text-sm font-medium">Mes <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="ml-2 border rounded p-2" /></label>
          <label className="text-sm font-medium">Mostrar artículos
            <select value={articleFilter} onChange={(event) => setArticleFilter(event.target.value as 'movements' | 'stock' | 'all')} className="ml-2 border rounded p-2 text-sm">
              <option value="movements">Solo artículos con movimientos en el mes</option>
              <option value="stock">Existencia inicial o final mayor a cero</option>
              <option value="all">Todos los artículos del catálogo</option>
            </select>
          </label>
        </div>
      </div>

      <section className="flex flex-wrap items-center gap-3 border rounded-md p-3 bg-slate-50">
        <span className="text-xs font-semibold text-slate-700">Criterio de valoración mostrado:</span>
        <div className="inline-flex gap-1 rounded-md bg-slate-200 p-1" role="group" aria-label="Criterio de valoración del consolidado mensual">
          <button type="button" aria-pressed={costBasis === 'precio_costo'} onClick={() => setCostBasis('precio_costo')} className={'rounded px-3 py-1.5 text-xs font-semibold ' + (costBasis === 'precio_costo' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>Precio de Costo / referencia</button>
          <button type="button" aria-pressed={costBasis === 'cpp'} onClick={() => setCostBasis('cpp')} className={'rounded px-3 py-1.5 text-xs font-semibold ' + (costBasis === 'cpp' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>CPP</button>
        </div>
        <span className="text-xs font-bold text-[#12304a]">Vista activa: {methodLabel}</span>
        <p className="w-full text-xs text-slate-600">
          {costBasis === 'cpp'
            ? 'El CPP se recalcula con el valor de la existencia inicial más las entradas del mes, dividido entre las unidades disponibles. Las salidas, autoconsumo, retiros y el inventario final se valoran con ese promedio.'
            : 'La vista de referencia utiliza el precio de costo actual del inventario cuando existe; si no, utiliza el último costo de entrada registrado y, como respaldo, el costo inicial.'}
          {' '}Cambiar esta vista no modifica ni reescribe las planillas guardadas.
        </p>
      </section>

      <p className="text-xs text-slate-600">Para el cierre contable o fiscal, mantenga el método uniforme acordado por el negocio con su contador. CPP se muestra como criterio predeterminado; la vista de costo de referencia es comparativa y no sustituye el método de valoración adoptado.</p>

      <div className="flex flex-wrap gap-2">
        <button disabled={!displayRows.length} onClick={() => void exportXlsx()} className="inline-flex gap-2 items-center px-3 py-2 rounded-md text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white transition-colors disabled:opacity-40"><FileSpreadsheet size={16} /> Exportar Excel · {methodShort}</button>
        <button disabled={!docs.length && !ledgerRows.length} onClick={exportPdf} className="inline-flex gap-2 items-center px-3 py-2 rounded-md text-xs font-semibold bg-[#12304a] hover:bg-[#0d2438] text-white transition-colors disabled:opacity-40"><FileText size={16} /> Exportar PDF · {methodShort}</button>
      </div>

      <div className="text-sm text-slate-600">Documentos encontrados: <b>{docs.length}</b> · Artículos mostrados: <b>{displayRows.length}</b> de <b>{rows.length}</b> del catálogo/consolidado</div>
      {fallbackRows.length > 0 && <div role="alert" className="border border-amber-300 bg-amber-50 text-amber-900 p-3 rounded text-xs"><strong>CPP sin base suficiente:</strong> {fallbackRows.length} artículo(s) no tienen unidades disponibles positivas para calcular un promedio ponderado. En esas filas se utiliza el costo de referencia como respaldo; revíselas antes de usar el consolidado como cierre.</div>}
      {discrepancyRows.length > 0 && <div role="alert" className="border border-amber-300 bg-amber-50 text-amber-900 p-3 rounded text-xs"><strong>Reconciliación pendiente:</strong> {discrepancyRows.length} producto(s) tienen un inventario final registrado distinto al calculado por movimientos. El consolidado muestra el saldo calculado (existencia inicial + entradas − salidas − autoconsumo − retiros), no el saldo final guardado. Revise los registros de origen.</div>}
      {spanningDocs.length > 0 && <div role="alert" className="border border-blue-200 bg-blue-50 text-blue-900 p-3 rounded text-xs"><strong>Períodos que atraviesan meses:</strong> {spanningDocs.length} planilla(s) incluyen fechas fuera del mes seleccionado. Se muestran por solapamiento, pero sus movimientos no pueden prorratearse por día con los datos actuales.</div>}

      <div className="overflow-x-auto">
        <table className="min-w-[1250px] w-full text-xs border-collapse tabular-nums">
          <thead><tr className="bg-slate-50 text-slate-700">
            {['Código', 'Descripción', 'Exist. inicial', 'Entradas', 'Salidas', 'Autoconsumo', 'Retiros', 'Inv. final', 'Val. Inicial', 'Val. Entradas', 'Val. Salidas', 'Val. Autocons.', 'Val. Retiros', 'Val. Final'].map((heading) => <th key={heading} className="border px-2 py-2 text-left">{heading}</th>)}
          </tr></thead>
          <tbody>{displayRows.map((row, index) => <tr key={(row.productId || row.codigo) + '-' + index} className="hover:bg-slate-50">
            <td className="border px-2 py-1">{row.codigo}</td>
            <td className="border px-2 py-1">{row.descripcion}</td>
            <td className="border px-2 py-1 text-right">{formatUnitsVE(row.inicial)}</td>
            <td className="border px-2 py-1 text-right">{formatUnitsVE(row.entradas)}</td>
            <td className="border px-2 py-1 text-right">{formatUnitsVE(row.salidas)}</td>
            <td className="border px-2 py-1 text-right">{formatUnitsVE(row.autoconsumo)}</td>
            <td className="border px-2 py-1 text-right">{formatUnitsVE(row.retiros)}</td>
            <td className="border px-2 py-1 text-right">{formatUnitsVE(row.final)}</td>
            <td className="border px-2 py-1 text-right">{fmt(row.initialValue)}</td>
            <td className="border px-2 py-1 text-right">{fmt(row.entradasValor)}</td>
            <td className="border px-2 py-1 text-right">{fmt(row.salidasValor)}</td>
            <td className="border px-2 py-1 text-right">{fmt(row.autoconsumoValor)}</td>
            <td className="border px-2 py-1 text-right">{fmt(row.retirosValor)}</td>
            <td className="border px-2 py-1 text-right font-semibold">{fmt(row.finalValor)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {!rows.length && <p className="py-10 text-center text-slate-500">No hay planillas guardadas ni movimientos de Kardex para este mes.</p>}
      {!docs.length && rows.length > 0 && <p className="text-xs text-amber-700">No hay planillas guardadas para este mes; se muestran los productos del Kardex cronológico.</p>}

      <section className="border border-slate-200 p-3 sm:p-4 bg-slate-50 space-y-2">
        <h2 className="font-bold text-sm text-[#12304a]">Kardex cronológico · apertura, movimientos y cierre</h2>
        {ledgerRows.some((row) => row.start_date !== month + '-01' && row.start_date.startsWith(month)) && <div role="alert" className="border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">Este mes incluye una conciliación inicial posterior al día 1. El saldo mostrado como apertura es el punto de conciliación, no una reconstrucción histórica de días anteriores a esa fecha.</div>}
        <p className="text-xs text-slate-600">El saldo inicial se reconstruye desde la apertura conciliada y los movimientos anteriores. El cierre pasa automáticamente como apertura del mes siguiente.</p>
        <div className="overflow-x-auto">
          <table className="min-w-[900px] w-full text-xs border-collapse tabular-nums">
            <thead><tr className="bg-white text-slate-700">{['Código', 'Artículo', 'Apertura mes', 'Entradas', 'Ventas/Salidas', 'Autoconsumo', 'Retiros', 'Ajustes +', 'Ajustes −', 'Cierre calculado', 'Mov.'].map((heading) => <th key={heading} className="border px-2 py-2 text-left">{heading}</th>)}</tr></thead>
            <tbody>{displayLedgerRows.map((row) => <tr key={row.product_id}>
              <td className="border px-2 py-1">{row.product_code}</td><td className="border px-2 py-1">{row.product_description}</td>
              <td className="border px-2 py-1 text-right">{formatUnitsVE(row.opening)}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(row.receipt)}</td>
              <td className="border px-2 py-1 text-right">{formatUnitsVE(row.sale)}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(row.consumption)}</td>
              <td className="border px-2 py-1 text-right">{formatUnitsVE(row.withdrawal)}</td><td className="border px-2 py-1 text-right">{formatUnitsVE(row.adjustmentIn)}</td>
              <td className="border px-2 py-1 text-right">{formatUnitsVE(row.adjustmentOut)}</td><td className="border px-2 py-1 text-right font-semibold">{formatUnitsVE(row.closing)}</td>
              <td className="border px-2 py-1 text-right">{row.movementCount}</td>
            </tr>)}</tbody>
          </table>
          {displayLedgerRows.length === 0 && <p className="text-xs text-slate-500 py-3">No hay aperturas conciliadas para el Kardex.</p>}
        </div>
      </section>
    </div>
  );
};
