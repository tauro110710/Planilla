export {};
declare global {
  interface Window {
    planillaDesktop?: {
      licenseStatus: () => Promise<Record<string, unknown>>;
      licenseRefresh: () => Promise<Record<string, unknown>>;
      licenseActivate: (key: string) => Promise<Record<string, unknown>>;
      licenseOpenPlans: () => Promise<{ ok: boolean }>;
      authSetupStatus: () => Promise<{ setupRequired: boolean }>;
      authSession: () => Promise<{ authenticated: boolean; user: { id: number; username: string } | null }>;
      authLogin: (credentials: { username: string; password: string }) => Promise<{ success: boolean; username: string }>;
      authSetupAdmin: (credentials: { username: string; password: string }) => Promise<{ success: boolean; username: string }>;
      authLogout: () => Promise<{ success: boolean }>;
      dataLoad: () => Promise<{ state: Record<string, string> }>;
      dataSave: (key: string, value: unknown) => Promise<{ saved: boolean }>;
      dataIntegrity: () => Promise<{ ok: boolean; checkedAt: string; message: string }>;
      dataBackup: () => Promise<{ saved?: boolean; canceled?: boolean; filePath?: string }>;
      dataRestore: () => Promise<{ restored?: boolean; restarting?: boolean; canceled?: boolean; preRestoreBackup?: string }>;
      dataFactoryReset: () => Promise<{ success: boolean; restarting: boolean; licensePreserved: boolean }>;
      inventoryDeleteProduct: (productId: string) => Promise<{ deleted: boolean; inventory: import('./planilla').InventoryProduct[] }>;
      inventoryConvertUsdCosts: (payload: { items: Array<{ productId: string; rate: number; date: string }> }) => Promise<{ saved: boolean; convertedCount: number; inventory: import('./planilla').InventoryProduct[]; productIds: string[] }>;
      inventoryBulkOpening: (payload: { productIds: string[]; date: string; costBasis: 'cpp' | 'precio_costo'; batchId: string; allowZero?: boolean; note?: string }) => Promise<{ saved: boolean; createdCount: number; inventory: import('./planilla').InventoryProduct[]; draft: import('./planilla').PlanillaDocument; productIds: string[] }>;
      inventoryApplyPlanillaMovement: (payload: {operationId:string;productId:string;date:string;type:'opening'|'receipt'|'sale'|'consumption'|'withdrawal'|'adjustment_in'|'adjustment_out';operationKind?:string;quantity:number;unitCost:number;note?:string;purchaseUsd?:number;purchaseRate?:number;purchaseRateDate?:string;draft:import('./planilla').PlanillaDocument}) => Promise<{saved:boolean;duplicate:boolean;inventory:import('./planilla').InventoryProduct[];draft:import('./planilla').PlanillaDocument}>;
      ledgerList: () => Promise<{ baselines: Array<{ product_id: string; product_code: string; product_description: string; start_date: string; opening_quantity: number; unit_cost: number; note: string; created_at: string; updated_at: string }>; movements: Array<{ id: string; product_id: string; movement_date: string; movement_type: 'receipt' | 'sale' | 'consumption' | 'withdrawal' | 'adjustment_in' | 'adjustment_out'; quantity: number; unit_cost: number; note: string; source_document: string; created_at: string }> }>;

    };
  }
}
