import { describe, expect, test } from 'bun:test';
import {
  computeProductCPP,
  calculateMonthlyClosingInventory,
  createEmptyRow,
  parseFlexibleNumber,
  recalculateInventarioFinal,
  findMatchingProduct,
} from '../src/utils/calculations';

describe('inventory balances', () => {
  test('preserves a negative balance instead of clamping to zero', () => {
    const row = createEmptyRow();
    row.existenciaInicial.unid = 10;
    row.existenciaInicial.costoUnit = 1;
    row.entradas.unid = 0;
    row.entradas.costoUnit = 1;
    row.salidas.unid = 12;
    expect(recalculateInventarioFinal(row).inventarioFinal.unid).toBe(-2);
  });

  test('applies receipts, sales, autoconsumption and withdrawals to the balance', () => {
    const row = createEmptyRow();
    row.existenciaInicial.unid = 10;
    row.existenciaInicial.costoUnit = 2;
    row.entradas.unid = 3;
    row.entradas.costoUnit = 4;
    row.salidas.unid = 2;
    row.autoconsumo.unid = 1;
    row.retiros.unid = 1;
    expect(recalculateInventarioFinal(row).inventarioFinal.unid).toBe(9);
  });

  test('does not link USD-pending products into the official planilla', () => {
    const row = createEmptyRow();
    row.productId = 'usd-pending';
    row.codigo = 'USD-1';
    row.descripcion = 'Costo pendiente USD';
    const pending = { id: 'usd-pending', codigo: 'USD-1', descripcion: 'Costo pendiente USD', categoria: 'General', stock: 5, costoUnit: 0, cpp: 0, entradas: [], precioVenta: 10, costoMoneda: 'USD', costoUsdOriginal: 2, conversionPendiente: true, updatedAt: '' };
    expect(findMatchingProduct(row, [pending])).toBeUndefined();
  });

  test('calculates weighted average cost for multiple entry batches', () => {
    expect(computeProductCPP([
      { id: 'a', fecha: '2026-01-01', unidades: 10, costoUnitario: 2 },
      { id: 'b', fecha: '2026-01-02', unidades: 5, costoUnitario: 4 },
    ], 0)).toBe(2.67);
  });
});

describe('monthly inventory continuity arithmetic', () => {
  test('month closing balance is derived from opening plus receipts less all outgoing categories', () => {
    expect(calculateMonthlyClosingInventory(100, 50, 35, 5, 3)).toBe(107);
  });
  test('next month opening can inherit previous closing balance without resetting', () => {
    const januaryClose = calculateMonthlyClosingInventory(100, 50, 35, 5, 3);
    const februaryClose = calculateMonthlyClosingInventory(januaryClose, 30, 22, 4, 1);
    expect(januaryClose).toBe(107);
    expect(februaryClose).toBe(110);
  });
});


describe('numeric parsing', () => {
  test('handles Venezuelan and US grouped decimal notation', () => {
    expect(parseFlexibleNumber('1.234,56')).toBe(1234.56);
    expect(parseFlexibleNumber('1,234.56')).toBe(1234.56);
    expect(parseFlexibleNumber('1.234')).toBe(1234);
    expect(parseFlexibleNumber('(12,50)')).toBe(-12.5);
  });

  test('rejects malformed strings', () => {
    expect(parseFlexibleNumber('12,3,4')).toBeNull();
    expect(parseFlexibleNumber('abc')).toBeNull();
  });
});

describe('monthly report valuation criteria', () => {
  test('calculates CPP from opening inventory and weighted receipts', async () => {
    const { calculateMonthlyCostValuation } = await import('../src/utils/calculations');
    const result = calculateMonthlyCostValuation({
      openingUnits: 100,
      openingUnitCost: 10,
      receiptUnits: 50,
      receiptValue: 1000,
      closingUnits: 90,
      outgoingUnits: 60,
      referenceUnitCost: 20,
    }, 'cpp');
    expect(result.cppUnitCost).toBeCloseTo(13.333333, 5);
    expect(result.initialValue).toBe(1000);
    expect(result.outgoingValue).toBe(800);
    expect(result.closingValue).toBe(1200);
    expect(result.usedReferenceFallback).toBe(false);
  });

  test('reference-cost view uses the reference price without changing the CPP basis', async () => {
    const { calculateMonthlyCostValuation } = await import('../src/utils/calculations');
    const result = calculateMonthlyCostValuation({
      openingUnits: 100,
      openingUnitCost: 10,
      receiptUnits: 50,
      receiptValue: 1000,
      closingUnits: 90,
      outgoingUnits: 60,
      referenceUnitCost: 20,
    }, 'precio_costo');
    expect(result.unitCost).toBe(20);
    expect(result.initialValue).toBe(2000);
    expect(result.outgoingValue).toBe(1200);
    expect(result.closingValue).toBe(1800);
    expect(result.cppUnitCost).toBeCloseTo(13.333333, 5);
  });

  test('falls back to reference cost when there is no positive available stock', async () => {
    const { calculateMonthlyCostValuation } = await import('../src/utils/calculations');
    const result = calculateMonthlyCostValuation({
      openingUnits: 0,
      openingUnitCost: 0,
      receiptUnits: 0,
      receiptValue: 0,
      closingUnits: -2,
      outgoingUnits: 3,
      referenceUnitCost: 7.5,
    }, 'cpp');
    expect(result.cppUnitCost).toBeNull();
    expect(result.unitCost).toBe(7.5);
    expect(result.closingValue).toBe(-15);
    expect(result.usedReferenceFallback).toBe(true);
  });
});

