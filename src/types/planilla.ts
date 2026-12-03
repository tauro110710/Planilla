export interface TripleColumn {
  unid: number | null;
  costoUnit: number | null;
  costoTotal: number | null;
}

export interface RetirosColumn {
  unid: number | null;
  total: number | null;
}

export interface PlanillaRow {
  id: string;
  productId?: string;
  codigo: string;
  descripcion: string;
  existenciaInicial: TripleColumn;
  entradas: TripleColumn;
  salidas: TripleColumn;
  autoconsumo: TripleColumn;
  retiros: RetirosColumn;
  inventarioFinal: TripleColumn;
}

export interface PlanillaHeader {
  empresa: string;
  rif: string;
  periodoDesde: string;
  periodoHasta: string;
}

export interface PlanillaDocument {
  id: string;
  updatedAt: string;
  header: PlanillaHeader;
  rows: PlanillaRow[];
}

export interface ExportOptions {
  includeTotalsRow: boolean;
  padBlankRows: boolean;
  minRowsPerSheet: number;
}

export type ProductCategory = string;

export interface ProductEntryBatch {
  id: string;
  fecha: string;
  unidades: number;
  costoUnitario: number;
  nota?: string;
  /** Original unit purchase price in USD, when the purchase invoice was denominated in USD. */
  costoUsdOriginal?: number;
  /** Bs/USD rate explicitly applied to this purchase. */
  tasaAplicada?: number;
  /** Date associated with the applied purchase rate (YYYY-MM-DD). */
  fechaTasa?: string;
}

export interface InventoryProduct {
  id: string;
  codigo: string;
  descripcion: string;
  categoria: ProductCategory;
  stock: number;
  costoUnit: number; // Precio de Costo (directo / última entrada)
  cpp: number; // Costo Promedio Ponderado calculado según entradas
  entradas: ProductEntryBatch[];
  precioVenta: number;
  /** Currency of the current acquisition cost. Missing values are legacy Bs records. */
  costoMoneda?: 'BS' | 'USD';
  /** Original imported USD unit cost, retained after conversion for audit. */
  costoUsdOriginal?: number;
  conversionPendiente?: boolean;
  tasaConversion?: number;
  fechaConversion?: string;
  /** Effective opening date retained for imported USD items until their cost is converted. */
  fechaExistenciaInicial?: string;
  updatedAt: string;
}

export type PlanillaSectionKey =
  | 'existenciaInicial'
  | 'entradas'
  | 'salidas'
  | 'autoconsumo'
  | 'retiros'
  | 'inventarioFinal';

export const PLANILLA_SECTION_OPTIONS: Array<{
  key: PlanillaSectionKey;
  label: string;
  shortLabel: string;
}> = [
  {
    key: 'existenciaInicial',
    label: 'EXISTENCIA INICIAL',
    shortLabel: 'Existencia Inicial',
  },
  {
    key: 'entradas',
    label: 'ENTRADAS (Compras)',
    shortLabel: 'Entradas (Compras)',
  },
  {
    key: 'salidas',
    label: 'SALIDAS (Ventas)',
    shortLabel: 'Salidas (Ventas)',
  },
  {
    key: 'autoconsumo',
    label: 'AUTOCONSUMO',
    shortLabel: 'Autoconsumo',
  },
  {
    key: 'retiros',
    label: 'RETIROS',
    shortLabel: 'Retiros',
  },
  {
    key: 'inventarioFinal',
    label: 'INVENTARIO FINAL',
    shortLabel: 'Inventario Final',
  },
];

export type CostBasis = 'precio_costo' | 'cpp';

export interface CompanySettings {
  empresa: string;
  rif: string;
}

