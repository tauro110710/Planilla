export type InventoryLedgerMovementType='receipt'|'sale'|'consumption'|'withdrawal'|'adjustment_in'|'adjustment_out';
export type InventoryLedgerBaseline={product_id:string;product_code:string;product_description:string;start_date:string;opening_quantity:number;unit_cost:number;note:string};
export type InventoryLedgerMovement={id:string;product_id:string;movement_date:string;movement_type:InventoryLedgerMovementType;quantity:number;unit_cost:number;note:string;source_document:string};
export type InventoryLedgerMonthSummary=InventoryLedgerBaseline&{opening:number;receipt:number;sale:number;consumption:number;withdrawal:number;adjustmentIn:number;adjustmentOut:number;closing:number;movementCount:number};
export const inventoryLedgerSignedQuantity=(movement:InventoryLedgerMovement)=>['receipt','adjustment_in'].includes(movement.movement_type)?movement.quantity:-movement.quantity;
export function calculateInventoryLedgerBalance(baseline:InventoryLedgerBaseline,movements:InventoryLedgerMovement[],asOf:string):number {
 if(asOf<baseline.start_date)return 0;
 return baseline.opening_quantity+movements.filter(m=>m.product_id===baseline.product_id&&m.movement_date>=baseline.start_date&&m.movement_date<=asOf).reduce((sum,m)=>sum+inventoryLedgerSignedQuantity(m),0);
}
export function calculateInventoryLedgerMonth(baseline:InventoryLedgerBaseline,movements:InventoryLedgerMovement[],month:string):InventoryLedgerMonthSummary|null {
 const start=month+'-01',end=month+'-'+String(new Date(Number(month.slice(0,4)),Number(month.slice(5,7)),0).getDate()).padStart(2,'0');
 if(baseline.start_date>end)return null;
 const valid=movements.filter(m=>m.product_id===baseline.product_id&&m.movement_date>=baseline.start_date);
 const prior=valid.filter(m=>m.movement_date<start);
 const current=valid.filter(m=>m.movement_date>=start&&m.movement_date<=end);
 const baselineBeforeOrAtMonthStart=baseline.start_date<=start;
 const opening=baselineBeforeOrAtMonthStart
  ? baseline.opening_quantity+prior.reduce((sum,m)=>sum+inventoryLedgerSignedQuantity(m),0)
  : 0;
 const baselineIntroducedDuringMonth=baseline.start_date>start&&baseline.start_date<=end?baseline.opening_quantity:0;
 const openingRegisteredDuringMonth=baseline.start_date>=start&&baseline.start_date<=end;
 const row:InventoryLedgerMonthSummary={...baseline,opening,receipt:0,sale:0,consumption:0,withdrawal:0,adjustmentIn:0,adjustmentOut:0,closing:opening+baselineIntroducedDuringMonth,movementCount:current.length+(openingRegisteredDuringMonth?1:0)};
 current.forEach(m=>{if(m.movement_type==='receipt')row.receipt+=m.quantity;else if(m.movement_type==='sale')row.sale+=m.quantity;else if(m.movement_type==='consumption')row.consumption+=m.quantity;else if(m.movement_type==='withdrawal')row.withdrawal+=m.quantity;else if(m.movement_type==='adjustment_in')row.adjustmentIn+=m.quantity;else row.adjustmentOut+=m.quantity;});
 row.closing=opening+baselineIntroducedDuringMonth+current.reduce((sum,m)=>sum+inventoryLedgerSignedQuantity(m),0);
 return row;
}
