import { describe, expect, test } from 'bun:test';
import { calculateInventoryLedgerBalance, calculateInventoryLedgerMonth } from '../src/utils/inventoryLedger';

const baseline={product_id:'p1',product_code:'A-1',product_description:'Producto',start_date:'2026-01-01',opening_quantity:100,unit_cost:5,note:'Conciliado'};
const movement=(id,date,type,quantity)=>({id,product_id:'p1',movement_date:date,movement_type:type,quantity,unit_cost:5,note:'',source_document:''});

describe('persistent chronological inventory ledger calculations',()=>{
 test('reconstructs chronological balance including negative stock',()=>{
  const movements=[movement('1','2026-01-03','receipt',20),movement('2','2026-01-05','sale',125),movement('3','2026-01-06','adjustment_in',3)];
  expect(calculateInventoryLedgerBalance(baseline,movements,'2026-01-05')).toBe(-5);
  expect(calculateInventoryLedgerBalance(baseline,movements,'2026-01-06')).toBe(-2);
 });
 test('monthly opening inherits all previous movements and month closing rolls forward',()=>{
  const movements=[movement('1','2026-01-03','receipt',20),movement('2','2026-01-05','sale',25),movement('3','2026-02-02','consumption',10),movement('4','2026-02-04','adjustment_in',2)];
  const january=calculateInventoryLedgerMonth(baseline,movements,'2026-01');
  const february=calculateInventoryLedgerMonth(baseline,movements,'2026-02');
  expect(january?.opening).toBe(100);expect(january?.closing).toBe(95);
  expect(february?.opening).toBe(95);expect(february?.closing).toBe(87);
 });
 test('carries a zero-unit opening forward and accepts the first receipt as a monthly movement',()=>{
  const zeroBaseline={...baseline,opening_quantity:0,unit_cost:0};
  const february=calculateInventoryLedgerMonth(zeroBaseline,[movement('z1','2026-02-02','receipt',8)],'2026-02');
  const march=calculateInventoryLedgerMonth(zeroBaseline,[movement('z1','2026-02-02','receipt',8)],'2026-03');
  expect(february?.opening).toBe(0);expect(february?.receipt).toBe(8);expect(february?.closing).toBe(8);
  expect(march?.opening).toBe(8);expect(march?.closing).toBe(8);
 });
 test('a baseline created after day one is not incorrectly reported as month opening',()=>{
  const midMonth={...baseline,start_date:'2026-01-15',opening_quantity:12};
  const january=calculateInventoryLedgerMonth(midMonth,[],'2026-01');
  const february=calculateInventoryLedgerMonth(midMonth,[],'2026-02');
  expect(january?.opening).toBe(0);expect(january?.closing).toBe(12);expect(january?.movementCount).toBe(1);
  expect(february?.opening).toBe(12);expect(february?.closing).toBe(12);expect(february?.movementCount).toBe(0);
 });
 test('returns no historical balance before the reconciliation date',()=>{
  const later={...baseline,start_date:'2026-03-15',opening_quantity:42};
  expect(calculateInventoryLedgerBalance(later,[],'2026-03-14')).toBe(0);
  expect(calculateInventoryLedgerMonth(later,[],'2026-02')).toBeNull();
  expect(calculateInventoryLedgerMonth(later,[],'2026-03')?.opening).toBe(0);expect(calculateInventoryLedgerMonth(later,[],'2026-03')?.closing).toBe(42);
 });
 test('categorizes monthly movement quantities without mixing outgoing classes',()=>{
  const movements=[movement('1','2026-01-02','receipt',6),movement('2','2026-01-03','sale',4),movement('3','2026-01-04','consumption',2),movement('4','2026-01-05','withdrawal',1),movement('5','2026-01-06','adjustment_out',3)];
  const row=calculateInventoryLedgerMonth(baseline,movements,'2026-01');
  expect(row?.receipt).toBe(6);expect(row?.sale).toBe(4);expect(row?.consumption).toBe(2);expect(row?.withdrawal).toBe(1);expect(row?.adjustmentOut).toBe(3);expect(row?.closing).toBe(96);
 });
});
