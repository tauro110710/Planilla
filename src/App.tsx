import React, { useEffect, useMemo, useState } from 'react';
import { UsageInstructionsButton } from './components/UsageInstructionsButton';
import {
  Download,
  FileDown,
  FileSpreadsheet,
  LogOut,
  Menu,
  Plus,
  Save,
  Search,
  RotateCcw,
  X,
} from 'lucide-react';
import { OfficialPlanillaGrid } from './components/OfficialPlanillaGrid';
import { SavedPeriodsView } from './components/SavedPeriodsView';
import { MonthlyReportView } from './components/MonthlyReportView';
import { InventoryModuleView } from './components/InventoryModuleView';
import { QuickPosDispatchBar } from './components/QuickPosDispatchBar';
import { InventoryLedgerView } from './components/InventoryLedgerView';
import { LoginPage } from './components/LoginPage';
import { PlanillaIcon, PlanillaLogo } from './components/PlanillaLogo';
import { SettingsView } from './components/SettingsView';
import { LicensePanel } from './components/LicensePanel';
import {
  CompanySettings,
  CostBasis,
  ExportOptions,
  InventoryProduct,
  PlanillaDocument,
  PlanillaHeader,
  PlanillaRow,
  ProductEntryBatch,
} from './types/planilla';
import {
  computePlanillaTotals,
  computeProductCPP,
  createEmptyDocument,
  createEmptyRow,
  findMatchingProduct,
  formatNumberVE,
  recalculateInventarioFinal,
  recalculateRowWithMethod,
  recalculateTripleTotal,
  round2,
  rowHasData,
  syncPlanillaWithCostBasis,
} from './utils/calculations';
import { exportPlanillaToExcel } from './utils/exportExcel';
import { exportPlanillaToPdf } from './utils/exportPdf';
import {
  applyDispatchToRows,
  DispatchLineRequest,
} from './utils/inventoryDispatch';

type ActiveView = 'editor' | 'inventory' | 'ledger' | 'history' | 'monthly' | 'settings';
const localDateISO = (date = new Date()) => date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');

// Serialize SQLite writes per key so stale requests cannot overwrite newer state.
const localStateWriteQueues = new Map<string, Promise<void>>();

export default function App() {
  const [sessionUser, setSessionUser] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [dataLoadError, setDataLoadError] = useState<string | null>(null);
  const [licenseInfo, setLicenseInfo] = useState<{expiresAt: string | null; remainingDays: number; expired: boolean; trialDays: number; state: string; blocked: boolean} | null>(null);
  const [licenseChecked, setLicenseChecked] = useState(false);
  const [licenseError, setLicenseError] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<ActiveView>('editor');
  const [companySettings, setCompanySettings] = useState<CompanySettings>({ empresa: '', rif: '' });
  const [doc, setDoc] = useState<PlanillaDocument>(() => createEmptyDocument());
  const [savedDocs, setSavedDocs] = useState<PlanillaDocument[]>([]);
  const [products, setProducts] = useState<InventoryProduct[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [autoCalculate, setAutoCalculate] = useState(true);
  const [costBasis, setCostBasis] = useState<CostBasis>('cpp');
  const [exportOptions, setExportOptions] = useState<ExportOptions>({
    includeTotalsRow: true,
    padBlankRows: true,
    minRowsPerSheet: 27,
  });
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [expiredBackupBusy, setExpiredBackupBusy] = useState(false);
  const [expiredBackupError, setExpiredBackupError] = useState<string | null>(null);

  const readStored = <T,>(value: unknown, fallback: T): T => {
    if (typeof value !== 'string') return fallback;
    try {
      const parsed = JSON.parse(value);
      return parsed === null || parsed === undefined ? fallback : (parsed as T);
    } catch {
      return fallback;
    }
  };
  const runLocalDbOperation = async <T,>(keys: string[], operation: () => Promise<T>): Promise<T> => {
    const previous = Promise.all(keys.map(key => (localStateWriteQueues.get(key) ?? Promise.resolve()).catch(() => undefined)));
    const current = previous.then(operation);
    const barrier = current.then(() => undefined, () => undefined);
    keys.forEach(key => localStateWriteQueues.set(key, barrier));
    try { return await current; }
    finally { keys.forEach(key => { if (localStateWriteQueues.get(key) === barrier) localStateWriteQueues.delete(key); }); }
  };
  const writeLocalDbState = async (key: string, value: unknown) => {
    if (!window.planillaDesktop) throw new Error('Backend local integrado no disponible.');
    await runLocalDbOperation([key], async () => { await window.planillaDesktop!.dataSave(key, value); });
  };

  useEffect(() => {
    if (!window.planillaDesktop) {
      setAuthChecked(true);
      return;
    }
    window.planillaDesktop.authSession().then(data => {
      if (data?.authenticated && data.user?.username) setSessionUser(data.user.username);
    }).catch(() => {}).finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (!sessionUser) { setDataLoaded(false); return; }
    let cancelled = false;
    if (!window.planillaDesktop) {
      setDataLoadError('Backend local integrado no disponible.');
      return;
    }
    window.planillaDesktop.dataLoad().then(data => {
      if (cancelled) return;
      const state = data?.state || {};
      const rawSettings = readStored<Partial<CompanySettings>>(state.company_settings, {});
      const settings: CompanySettings = {
        empresa: typeof rawSettings?.empresa === 'string' ? rawSettings.empresa : '',
        rif: typeof rawSettings?.rif === 'string' ? rawSettings.rif : '',
      };
      setCompanySettings(settings);
      const fallbackDoc = createEmptyDocument(settings);
      const rawDraft = readStored<Partial<PlanillaDocument>>(state.draft, {});
      const normalizedDoc: PlanillaDocument = {
        ...fallbackDoc,
        ...(rawDraft && typeof rawDraft === 'object' ? rawDraft : {}),
        header: {
          ...fallbackDoc.header,
          ...(rawDraft?.header && typeof rawDraft.header === 'object' ? rawDraft.header : {}),
        },
        rows: Array.isArray(rawDraft?.rows) && rawDraft.rows.length > 0 ? rawDraft.rows : fallbackDoc.rows,
      };
      setDoc(normalizedDoc);
      const rawHistory = readStored<unknown>(state.history, []);
      setSavedDocs(Array.isArray(rawHistory) ? (rawHistory as PlanillaDocument[]) : []);
      const rawInventory = readStored<unknown>(state.inventory, []);
      setProducts(Array.isArray(rawInventory) ? (rawInventory as InventoryProduct[]) : []);
      const rawCostBasis = readStored<unknown>(state.cost_basis, 'cpp');
      setCostBasis(rawCostBasis === 'precio_costo' ? 'precio_costo' : 'cpp');
      const rawAutoCalc = readStored<unknown>(state.auto_calculate, true);
      setAutoCalculate(typeof rawAutoCalc === 'boolean' ? rawAutoCalc : true);
      const rawExportOpts = readStored<Partial<ExportOptions>>(state.export_options, {});
      setExportOptions({
        includeTotalsRow: typeof rawExportOpts?.includeTotalsRow === 'boolean' ? rawExportOpts.includeTotalsRow : true,
        padBlankRows: typeof rawExportOpts?.padBlankRows === 'boolean' ? rawExportOpts.padBlankRows : true,
        minRowsPerSheet: typeof rawExportOpts?.minRowsPerSheet === 'number' ? rawExportOpts.minRowsPerSheet : 27,
      });
      setDataLoaded(true);
    }).catch(error => { if (!cancelled) setDataLoadError(error instanceof Error ? error.message : 'Error leyendo SQLite local.'); });
    return () => { cancelled = true; };
  }, [sessionUser]);

  useEffect(() => { if (sessionUser && dataLoaded) void writeLocalDbState('draft', doc).catch(e => setFeedback(e.message)); }, [sessionUser, dataLoaded, doc]);
  useEffect(() => { if (sessionUser && dataLoaded) void writeLocalDbState('history', savedDocs).catch(e => setFeedback(e.message)); }, [sessionUser, dataLoaded, savedDocs]);
  useEffect(() => { if (sessionUser && dataLoaded) void writeLocalDbState('inventory', products).catch(e => setFeedback(e.message)); }, [sessionUser, dataLoaded, products]);
  useEffect(() => { if (sessionUser && dataLoaded) void writeLocalDbState('company_settings', companySettings).catch(e => setFeedback(e.message)); }, [sessionUser, dataLoaded, companySettings]);
  useEffect(() => { if (sessionUser && dataLoaded) void writeLocalDbState('cost_basis', costBasis).catch(e => setFeedback(e.message)); }, [sessionUser, dataLoaded, costBasis]);
  useEffect(() => { if (sessionUser && dataLoaded) void writeLocalDbState('auto_calculate', autoCalculate).catch(e => setFeedback(e.message)); }, [sessionUser, dataLoaded, autoCalculate]);
  useEffect(() => { if (sessionUser && dataLoaded) void writeLocalDbState('export_options', exportOptions).catch(e => setFeedback(e.message)); }, [sessionUser, dataLoaded, exportOptions]);

  useEffect(() => {
    if (!sessionUser) {
      setLicenseInfo(null);
      setLicenseChecked(false);
      setLicenseError(null);
      return;
    }
    let cancelled = false;
    setLicenseChecked(false);
    setLicenseError(null);
    if (!window.planillaDesktop) {
      setLicenseError('Backend local integrado no disponible.');
      setLicenseChecked(true);
      return;
    }
    window.planillaDesktop.licenseStatus()
      .then(data => {
        if (typeof data.blocked !== 'boolean' || typeof data.state !== 'string') throw new Error('Respuesta de licencia inválida.');
        const remainingDays = typeof data.remainingMs === 'number' ? Math.ceil(Math.max(0, data.remainingMs) / 86400000) : 0;
        const licenseData = data as Record<string, any>;
        const normalized = { ...licenseData, state: licenseData.state as string, blocked: licenseData.blocked as boolean, expired: licenseData.blocked as boolean, remainingDays, expiresAt: (licenseData.trialExpiresAt as string | undefined) || null, trialDays: 5 };
        if (!cancelled) setLicenseInfo(normalized);
      })
      .catch(error => {
        if (!cancelled) {
          setLicenseInfo(null);
          setLicenseError(error instanceof Error ? error.message : 'Error verificando licencia local.');
        }
      })
      .finally(() => { if (!cancelled) setLicenseChecked(true); });
    return () => { cancelled = true; };
  }, [sessionUser]);

  const showFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const handleCostBasisChange = (nextBasis: CostBasis) => {
    setCostBasis(nextBasis);
    setDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      rows: syncPlanillaWithCostBasis(prev.rows, products, nextBasis),
    }));
    showFeedback(
      nextBasis === 'cpp'
        ? 'Planilla actualizada al Costo Promedio Ponderado (CPP)'
        : 'Planilla actualizada al Precio de Costo'
    );
  };

  const handleSaveSettings = (next: CompanySettings) => {
    setCompanySettings(next);
    setDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      header: {
        ...prev.header,
        empresa: next.empresa,
        rif: next.rif,
      },
    }));
    showFeedback('Configuración de empresa guardada y aplicada a la planilla');
  };

  const handleHeaderChange = (patch: Partial<PlanillaHeader>) => {
    setDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      header: { ...prev.header, ...patch },
    }));
  };

  const handleTextChange = (
    rowId: string,
    field: 'codigo' | 'descripcion',
    value: string
  ) => {
    const blocked = products.find(product => product.conversionPendiente && (
      (field === 'codigo' && product.codigo.trim().toLocaleLowerCase('es') === value.trim().toLocaleLowerCase('es')) ||
      (field === 'descripcion' && product.descripcion.trim().toLocaleLowerCase('es') === value.trim().toLocaleLowerCase('es'))
    ));
    if (blocked) { showFeedback('"' + blocked.descripcion + '" tiene costo USD pendiente. Conviértelo a Bs desde Inventario antes de incluirlo en la planilla.'); return; }
    setDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      rows: prev.rows.map((r) => (r.id === rowId ? { ...r, [field]: value } : r)),
    }));
  };

  const handleRowFieldChange = (
    rowId: string,
    section:
      | 'existenciaInicial'
      | 'entradas'
      | 'salidas'
      | 'autoconsumo'
      | 'inventarioFinal',
    field: 'unid' | 'costoUnit' | 'costoTotal',
    value: number | null
  ) => {
    const currentRow = doc.rows.find(row => row.id === rowId);
    const blocked = currentRow && products.find(product => product.conversionPendiente && (
      currentRow.productId === product.id ||
      (currentRow.codigo.trim() && currentRow.codigo.trim().toLocaleLowerCase('es') === product.codigo.trim().toLocaleLowerCase('es')) ||
      (currentRow.descripcion.trim() && currentRow.descripcion.trim().toLocaleLowerCase('es') === product.descripcion.trim().toLocaleLowerCase('es'))
    ));
    if (blocked) { showFeedback('"' + blocked.descripcion + '" tiene costo USD pendiente. No puede registrarse en la planilla hasta convertirlo a Bs.'); return; }
    setDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      rows: prev.rows.map((row) => {
        if (row.id !== rowId) return row;

        let updatedSection = { ...row[section], [field]: value };
        if (autoCalculate && field !== 'costoTotal') {
          updatedSection = recalculateTripleTotal(updatedSection);
        }

        let updatedRow: PlanillaRow = {
          ...row,
          [section]: updatedSection,
        };

        if (autoCalculate && section !== 'inventarioFinal') {
          const linked = findMatchingProduct(updatedRow, products);
          updatedRow = recalculateInventarioFinal(updatedRow, costBasis, linked);
        }

        return updatedRow;
      }),
    }));
  };

  const handleRetirosChange = (
    rowId: string,
    field: 'unid' | 'total',
    value: number | null
  ) => {
    setDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      rows: prev.rows.map((row) => {
        if (row.id !== rowId) return row;
        let updatedRow: PlanillaRow = {
          ...row,
          retiros: { ...row.retiros, [field]: value },
        };
        if (autoCalculate) {
          const linked = findMatchingProduct(updatedRow, products);
          updatedRow = recalculateInventarioFinal(updatedRow, costBasis, linked);
        }
        return updatedRow;
      }),
    }));
  };

  const handleRecalculateRow = (rowId: string) => {
    setDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      rows: prev.rows.map((row) =>
        row.id === rowId ? recalculateRowWithMethod(row, costBasis, products) : row
      ),
    }));
    showFeedback(
      costBasis === 'cpp'
        ? 'Fila recalculada con CPP'
        : 'Fila recalculada con Precio de Costo'
    );
  };

  const handleDeleteRow = (rowId: string) => {
    setDoc((prev) => {
      const next = prev.rows.filter((r) => r.id !== rowId);
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        rows: next.length > 0 ? next : [createEmptyRow(0)],
      };
    });
  };

  const handleAddRow = () => {
    setDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      rows: [...prev.rows, createEmptyRow(prev.rows.length)],
    }));
  };

  const handleSaveToHistory = () => {
    const blockedRow = doc.rows.find(row => rowHasData(row) && products.some(product => product.conversionPendiente && (row.productId === product.id || (row.codigo.trim() && row.codigo.trim().toLocaleLowerCase('es') === product.codigo.trim().toLocaleLowerCase('es')) || (row.descripcion.trim() && row.descripcion.trim().toLocaleLowerCase('es') === product.descripcion.trim().toLocaleLowerCase('es')))));
    if (blockedRow) { showFeedback('No se puede guardar la planilla: contiene un producto con costo USD pendiente de conversión.'); return; }
    const now = new Date().toISOString();
    const updatedDoc: PlanillaDocument = { ...doc, updatedAt: now };
    setDoc(updatedDoc);
    setSavedDocs((prev) => {
      const exists = prev.some((d) => d.id === updatedDoc.id);
      if (exists) {
        return prev.map((d) => (d.id === updatedDoc.id ? updatedDoc : d));
      }
      return [updatedDoc, ...prev];
    });
    showFeedback('Período guardado en el historial');
  };

  // POS Inventory Handlers
  const handleAddProduct = async (
    newProd: Omit<InventoryProduct, 'id' | 'updatedAt' | 'cpp' | 'entradas'>
  ) => {
    const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `prod-${Date.now()}`;
    const today = localDateISO();
    const entradas: ProductEntryBatch[] = newProd.stock > 0 && !newProd.conversionPendiente && newProd.costoMoneda !== 'USD'
      ? [{ id: `init-${id}`, fecha: today, unidades: newProd.stock, costoUnitario: newProd.costoUnit, nota: 'Existencia inicial' }]
      : [];
    const created: InventoryProduct = { ...newProd, id, entradas, cpp: computeProductCPP(entradas, newProd.costoUnit), updatedAt: new Date().toISOString() };
    const nextProducts = [created, ...products];
    setProducts(nextProducts);
    await writeLocalDbState('inventory', nextProducts);
    if (!created.conversionPendiente && created.costoMoneda !== 'USD') {
      if (!window.planillaDesktop) throw new Error('Backend SQLite local no disponible.');
      const result = await window.planillaDesktop.inventoryBulkOpening({
        productIds: [id], date: today, costBasis, batchId: `product-create-${id}`, allowZero: true,
        note: 'Existencia inicial automática al dar de alta el producto',
      });
      if (!result.saved) throw new Error('SQLite no confirmó la existencia inicial del producto.');
      setDoc(result.draft);
    }
    showFeedback(`Producto "${created.descripcion}" registrado con Existencia Inicial de ${created.stock} unidades`);
  };

  const handleImportInventory = async (
    importedRows: Array<Omit<InventoryProduct, 'id' | 'updatedAt' | 'cpp' | 'entradas'>>,
    openingDate: string,
  ) => {
    const now = new Date().toISOString();
    const created: InventoryProduct[] = importedRows.map((item) => {
      const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `import-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const entradas: ProductEntryBatch[] = item.stock > 0 && !item.conversionPendiente && item.costoMoneda !== 'USD'
        ? [{ id: `init-${id}`, fecha: openingDate, unidades: item.stock, costoUnitario: item.costoUnit, nota: 'Existencia inicial importada' }]
        : [];
      return { ...item, id, fechaExistenciaInicial: openingDate, entradas, cpp: computeProductCPP(entradas, item.costoUnit), updatedAt: now };
    });
    const nextProducts = [...created, ...products];
    await writeLocalDbState('inventory', nextProducts);
    setProducts(nextProducts);
    const ready = created.filter((item) => !item.conversionPendiente && item.costoMoneda !== 'USD');
    if (ready.length) {
      if (!window.planillaDesktop) throw new Error('Backend SQLite local no disponible.');
      const result = await window.planillaDesktop.inventoryBulkOpening({
        productIds: ready.map((item) => item.id), date: openingDate, costBasis,
        batchId: `inventory-import-${Date.now()}`, allowZero: true,
        note: 'Existencia inicial registrada automáticamente desde carga masiva',
      });
      if (!result.saved) throw new Error('SQLite no confirmó las existencias iniciales importadas.');
      setDoc(result.draft);
    }
    const pending = created.length - ready.length;
    showFeedback(`${ready.length} producto(s) importados con Existencia Inicial, incluidos los de saldo cero.${pending ? ' ' + pending + ' artículo(s) USD quedan pendientes de conversión antes de registrar su apertura.' : ''}`);
  };

  const handleUpdateProduct = (id: string, patch: Partial<InventoryProduct>) => {
    setProducts((prev) => {
      const nextProducts = prev.map((product) => product.id === id ? {
        ...product,
        codigo: patch.codigo ?? product.codigo,
        descripcion: patch.descripcion ?? product.descripcion,
        categoria: patch.categoria ?? product.categoria,
        precioVenta: patch.precioVenta ?? product.precioVenta,
        updatedAt: new Date().toISOString(),
      } : product);
      setDoc((prevDoc) => ({...prevDoc,updatedAt:new Date().toISOString(),rows:syncPlanillaWithCostBasis(prevDoc.rows,nextProducts,costBasis)}));
      return nextProducts;
    });
    showFeedback('Ficha del producto actualizada');
  };

  const handleConvertUsdCosts = async (items: Array<{productId:string;rate:number;date:string}>) => {
    if (!window.planillaDesktop) throw new Error('Backend SQLite local no disponible.');
    const result = await runLocalDbOperation(['inventory'], () => window.planillaDesktop!.inventoryConvertUsdCosts({items}));
    if (!result.saved) throw new Error('SQLite no confirmó la conversión de costos.');
    setProducts(result.inventory);
    let latestDraft: PlanillaDocument | null = null;
    const convertedIds = new Set(items.map(item => item.productId));
    const pendingOpenings = result.inventory.filter(product => convertedIds.has(product.id) && product.fechaExistenciaInicial && !product.conversionPendiente);
    const groups = new Map<string, InventoryProduct[]>();
    pendingOpenings.forEach(product => {
      const date = product.fechaExistenciaInicial!;
      groups.set(date, [...(groups.get(date) || []), product]);
    });
    for (const [date, group] of groups) {
      const opening = await runLocalDbOperation(['inventory', 'draft'], () => window.planillaDesktop!.inventoryBulkOpening({
        productIds: group.map(product => product.id), date, costBasis,
        batchId: 'usd-opening-' + date + '-' + group.map(product => product.id).join('-').slice(0, 80),
        allowZero: true,
        note: 'Existencia inicial importada; costo USD convertido a bolívares',
      }));
      if (!opening.saved) throw new Error('SQLite no confirmó la existencia inicial de los productos convertidos.');
      latestDraft = opening.draft;
    }
    if (latestDraft) setDoc(latestDraft);
    else setDoc(prev => ({...prev,updatedAt:new Date().toISOString(),rows:syncPlanillaWithCostBasis(prev.rows,result.inventory,costBasis)}));
    showFeedback(result.convertedCount+' costo(s) USD convertidos a bolívares. Las existencias iniciales importadas también quedaron registradas con su fecha original.');
  };

  const handleDeleteProduct = async (id: string) => {
    if (!window.planillaDesktop) {
      showFeedback('Backend SQLite local no disponible. No se eliminó el producto.');
      return;
    }
    try {
      const result = await runLocalDbOperation(['inventory'], () => window.planillaDesktop!.inventoryDeleteProduct(id));
      if (!result.deleted) {
        showFeedback('El producto ya no está registrado en el inventario.');
        return;
      }
      setProducts(result.inventory);
      showFeedback('Producto eliminado del inventario local.');
    } catch (error) {
      showFeedback(error instanceof Error ? error.message : 'No se pudo eliminar el producto.');
    }
  };

  const handleQuickDispatch = async (item: DispatchLineRequest) => {
    if (!window.planillaDesktop) throw new Error('Backend SQLite local no disponible.');
    const typeBySection: Record<string, 'opening'|'receipt'|'sale'|'consumption'|'withdrawal'|'adjustment_in'|'adjustment_out'> = {existenciaInicial:'opening',entradas:item.operationKind==='adjustment_in'?'adjustment_in':'receipt',salidas:item.operationKind==='adjustment_out'?'adjustment_out':item.operationKind==='shrinkage'?'sale':'sale',autoconsumo:'consumption',retiros:'withdrawal'};
    const type=typeBySection[item.section];
    if(!type) throw new Error('Tipo de movimiento no permitido.');
    const operationId=item.operationId||(typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():`planilla-${Date.now()}`);
    const periodStart=doc.header.periodoDesde.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const movementDate=item.section==='entradas'&&item.purchaseRateDate?item.purchaseRateDate:(periodStart?periodStart[3]+'-'+periodStart[2]+'-'+periodStart[1]:localDateISO());
    const nextDraft:PlanillaDocument={...doc,updatedAt:new Date().toISOString(),rows:applyDispatchToRows(doc.rows,[item],{mergeByProduct:true,autoCalculateFinal:autoCalculate,costBasis,products})};
    const purchaseNote=type==='receipt'&&item.purchaseUsd!==undefined?`${String(item.reason||'').trim()} · Compra en USD: ${item.purchaseUsd}; tasa aplicada Bs/USD: ${item.purchaseRate}; fecha de tasa: ${item.purchaseRateDate}; equivalente registrado: Bs ${item.unitCost}`:type==='receipt'?`${String(item.reason||'').trim()} · Compra en Bs: precio unitario registrado Bs ${item.unitCost}`:type==='opening'?`Existencia inicial · ${String(item.reason||'').trim()}`:String(item.reason||'').trim();
    const result=await runLocalDbOperation(['inventory','draft'],()=>window.planillaDesktop!.inventoryApplyPlanillaMovement({operationId,productId:item.product.id,date:movementDate,type,operationKind:item.operationKind,quantity:item.quantity,unitCost:item.unitCost,note:purchaseNote,...(type==='receipt'&&item.purchaseUsd!==undefined?{purchaseUsd:item.purchaseUsd,purchaseRate:item.purchaseRate,purchaseRateDate:item.purchaseRateDate}:{}),draft:nextDraft}));
    if(!result.saved||!result.draft) throw new Error('No se pudo guardar el movimiento y la planilla en SQLite.');
    setProducts(result.inventory);
    setDoc(result.draft);
    showFeedback(result.duplicate?'Se recuperó la operación ya registrada, sin duplicarla.':`"${item.product.descripcion}" registrado en Planilla Oficial, Inventario y Kardex`);
  };

  const handleExportPdf = () => {
    const blockedRow = doc.rows.find(row => rowHasData(row) && products.some(product => product.conversionPendiente && (row.productId === product.id || (row.codigo.trim() && row.codigo.trim().toLocaleLowerCase('es') === product.codigo.trim().toLocaleLowerCase('es')) || (row.descripcion.trim() && row.descripcion.trim().toLocaleLowerCase('es') === product.descripcion.trim().toLocaleLowerCase('es')))));
    if (blockedRow) { showFeedback('No se puede exportar: la planilla contiene un producto con costo USD pendiente de conversión.'); return; }
    exportPlanillaToPdf(doc, exportOptions);
    showFeedback('Archivo PDF descargado');
  };

  const handleExportExcel = async () => {
    const blockedRow = doc.rows.find(row => rowHasData(row) && products.some(product => product.conversionPendiente && (row.productId === product.id || (row.codigo.trim() && row.codigo.trim().toLocaleLowerCase('es') === product.codigo.trim().toLocaleLowerCase('es')) || (row.descripcion.trim() && row.descripcion.trim().toLocaleLowerCase('es') === product.descripcion.trim().toLocaleLowerCase('es')))));
    if (blockedRow) { showFeedback('No se puede exportar: la planilla contiene un producto con costo USD pendiente de conversión.'); return; }
    setIsExportingExcel(true);
    try {
      await exportPlanillaToExcel(doc, exportOptions);
      showFeedback('Archivo Excel (.xlsx) descargado');
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleExportSavedPdf = (saved: PlanillaDocument) => {
    exportPlanillaToPdf(saved, exportOptions);
    showFeedback('PDF de la planilla histórica descargado');
  };

  const handleExportSavedExcel = async (saved: PlanillaDocument) => {
    setIsExportingExcel(true);
    try { await exportPlanillaToExcel(saved, exportOptions); showFeedback('Excel de la planilla histórica descargado'); }
    finally { setIsExportingExcel(false); }
  };

  const handlePrintSaved = (saved: PlanillaDocument) => {
    const blob = exportPlanillaToPdf(saved, exportOptions, false);
    const url = URL.createObjectURL(blob);
    const printWindow = window.open(url, '_blank');
    if (!printWindow) { URL.revokeObjectURL(url); showFeedback('El navegador bloqueó la vista de impresión. Permita las ventanas emergentes e inténtelo de nuevo.'); return; }
    showFeedback('Se abrió la planilla PDF; use Imprimir en el visor.');
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const handleShareSaved = async (saved: PlanillaDocument, format: 'pdf' | 'excel') => {
    const safeName = (saved.header.empresa || 'Planilla_177_SENIAT').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    const blob = format === 'pdf' ? exportPlanillaToPdf(saved, exportOptions, false) : await exportPlanillaToExcel(saved, exportOptions, false);
    const mime = format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const file = new File([blob], safeName + '_Art177_ISLR.' + (format === 'pdf' ? 'pdf' : 'xlsx'), { type: mime });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Planilla Artículo 177 · ' + (saved.header.empresa || 'Empresa') });
      showFeedback('Planilla compartida en ' + format.toUpperCase()); return;
    }
    if (format === 'pdf') exportPlanillaToPdf(saved, exportOptions); else await exportPlanillaToExcel(saved, exportOptions);
    showFeedback('Este equipo no ofrece compartir archivos directamente. Se descargó el archivo para adjuntarlo desde su aplicación de correo o mensajería.');
  };
  const handleClearForm = () => {
    setDoc(
      createEmptyDocument({
        empresa: companySettings.empresa,
        rif: companySettings.rif,
      })
    );
    setSearchQuery('');
    showFeedback('Planilla reiniciada');
  };

  const visibleRowIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    const set = new Set<string>();
    for (const r of doc.rows) {
      if (
        r.codigo.toLowerCase().includes(q) ||
        r.descripcion.toLowerCase().includes(q)
      ) {
        set.add(r.id);
      }
    }
    return set;
  }, [doc.rows, searchQuery]);

  const activeRows = useMemo(() => doc.rows.filter(rowHasData), [doc.rows]);
  const totals = useMemo(() => computePlanillaTotals(activeRows), [activeRows]);

  const handleLogin = async (username: string, password: string) => {
    if (!window.planillaDesktop) throw new Error('Backend local integrado no disponible.');
    const result = await window.planillaDesktop.authLogin({ username, password });
    setSessionUser(result.username);
  };

  const handleSetupAdmin = async (username: string, password: string) => {
    if (!window.planillaDesktop) throw new Error('Backend local integrado no disponible.');
    const result = await window.planillaDesktop.authSetupAdmin({ username, password });
    setSessionUser(result.username);
  };

  const handleLogout = async () => {
    await window.planillaDesktop?.authLogout().catch(() => {});
    setSessionUser(null);
    setDataLoaded(false);
  };

  if (!authChecked) return <div className="min-h-screen flex items-center justify-center text-sm text-slate-600">Verificando sesión local...</div>;
  if (!sessionUser) return <LoginPage onLogin={handleLogin} onSetupAdmin={handleSetupAdmin} />;
  if (sessionUser && !licenseChecked) return <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 text-sm text-slate-600"><PlanillaIcon className="w-11 h-11 rounded-lg" /><span>Verificando prueba/licencia local...</span></div>;
  if (sessionUser && licenseError) return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white border border-amber-200 p-7 text-center space-y-4">
        <PlanillaLogo className="h-8 w-auto mx-auto" />
        <h1 className="text-xl font-bold text-[#12304a]">No se pudo verificar la licencia</h1>
        <p className="text-sm text-slate-600">{licenseError}</p>
        <p className="text-xs text-slate-500">Por seguridad, Planilla no abrirá los módulos hasta confirmar el estado de la prueba o licencia. Sus datos SQLite permanecen en este equipo.</p>
        <button type="button" onClick={() => window.location.reload()} className="inline-flex w-full justify-center px-4 py-3 bg-[#12304a] text-white text-sm font-semibold rounded-md">Reintentar verificación</button>
        <button type="button" onClick={handleLogout} className="text-sm text-slate-600 underline">Cerrar sesión</button>
      </div>
    </div>
  );
  if (licenseInfo?.expired) return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white border border-slate-200 p-7 text-center space-y-4">
        <PlanillaLogo className="h-8 w-auto mx-auto" />
        <h1 className="text-xl font-bold text-[#12304a]">Prueba de Planilla Art.177 finalizada</h1>
        <p className="text-sm text-slate-600">La prueba de 5 días ha vencido. Sus datos permanecen en esta computadora, dentro de SQLite local.</p>
        <LicensePanel />
        <a href="https://crm-sicoven.vercel.app/" target="_blank" rel="noreferrer" className="inline-flex w-full justify-center px-4 py-3 bg-[#12304a] text-white text-sm font-semibold rounded-md">VER PLANES</a>
        <button type="button" disabled={expiredBackupBusy} onClick={async () => {
          setExpiredBackupBusy(true);
          setExpiredBackupError(null);
          try {
            const result = await window.planillaDesktop?.dataBackup();
            if (!result) throw new Error('Backend local integrado no disponible.');
            if (result.canceled) setExpiredBackupError('Respaldo cancelado.');
            else if (result.saved) setExpiredBackupError(null);
          } catch (error) {
            setExpiredBackupError(error instanceof Error ? error.message : 'Error descargando respaldo.');
          } finally {
            setExpiredBackupBusy(false);
          }
        }} className="inline-flex w-full justify-center items-center gap-2 px-4 py-3 bg-white text-slate-900 border border-slate-300 text-sm font-semibold rounded-md disabled:opacity-50"><Download className="w-4 h-4"/>{expiredBackupBusy ? 'Generando respaldo…' : 'Descargar respaldo SQLite'}</button>
        {expiredBackupError && <p role="alert" className="text-xs text-red-700">{expiredBackupError}</p>}
        <button type="button" onClick={handleLogout} className="text-sm text-slate-600 underline">Cerrar sesión</button>
      </div>
    </div>
  );

  if (dataLoadError && sessionUser && !dataLoaded) return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white border border-red-200 p-7 text-center space-y-4">
        <PlanillaLogo className="h-8 w-auto mx-auto" />
        <h1 className="text-xl font-bold text-[#12304a]">No se pudo leer la base SQLite local</h1>
        <p className="text-sm text-slate-600">{dataLoadError}</p>
        <p className="text-xs text-slate-500">No se abrirá la aplicación con valores iniciales ni datos de demostración.</p>
        <button type="button" onClick={() => window.location.reload()} className="inline-flex w-full justify-center px-4 py-3 bg-[#12304a] text-white text-sm font-semibold rounded-md">Reintentar lectura</button>
        <button type="button" onClick={handleLogout} className="text-sm text-slate-600 underline">Cerrar sesión</button>
      </div>
    </div>
  );

  const navigateTo = (view: ActiveView) => {
    setActiveView(view);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden flex flex-col bg-slate-50 text-slate-900">
      {/* Top Navigation Bar — responsive with strict 3-zone desktop contract */}
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3">
        <div className="flex items-center justify-between gap-4 lg:gap-8">
          <button type="button" onClick={() => navigateTo('editor')} className="shrink-0 focus-visible:outline-2 focus-visible:outline-[#1e6da4]" aria-label="Ir a Planilla Oficial">
            <PlanillaLogo className="h-9 sm:h-10 w-auto max-w-[240px]" />
          </button>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => navigateTo('editor')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                activeView === 'editor'
                  ? 'text-[#12304a] border-[#12304a]'
                  : 'border-transparent hover:text-[#12304a]'
              }`}
            >
              Planilla Oficial
            </button>
            <button
              type="button"
              onClick={() => navigateTo('inventory')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                activeView === 'inventory'
                  ? 'text-[#12304a] border-[#12304a]'
                  : 'border-transparent hover:text-[#12304a]'
              }`}
            >
              Inventario POS
            </button>
            
            <button
              type="button"
              onClick={() => navigateTo('ledger')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${activeView === 'ledger' ? 'text-[#12304a] border-[#12304a]' : 'border-transparent hover:text-[#12304a]'}`}
            >
              Kardex Cronológico
            </button>
            <button type="button" onClick={() => navigateTo('monthly')} className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${activeView === 'monthly' ? 'text-[#12304a] border-[#12304a]' : 'border-transparent hover:text-[#12304a]'}`}>Reporte Mensual</button>
            <button type="button" onClick={() => navigateTo('history')} className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${activeView === 'history' ? 'text-[#12304a] border-[#12304a]' : 'border-transparent hover:text-[#12304a]'}`}>Historial</button>
            <button type="button" onClick={() => navigateTo('history')} className={`px-3 py-2.5 rounded-md text-left border ${activeView === 'history' ? 'bg-[#12304a] text-white border-[#12304a]' : 'bg-slate-50 text-slate-700 border-slate-200'}`}>Historial</button>
            <button
              type="button"
              onClick={() => navigateTo('settings')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                activeView === 'settings'
                  ? 'text-[#12304a] border-[#12304a]'
                  : 'border-transparent hover:text-[#12304a]'
              }`}
            >
              Configuración
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLogout}
              title="Cerrar sesión"
              className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-[#12304a] transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Salir</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              className="inline-flex items-center gap-2 px-3 sm:px-4 py-2 text-xs font-semibold text-white bg-[#12304a] rounded-md hover:bg-[#0d2438] transition-colors whitespace-nowrap shrink-0"
            >
              <FileDown className="w-4 h-4" />
              <span>Exportar PDF</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Cerrar menú' : 'Abrir menú'}
              aria-expanded={mobileMenuOpen}
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 text-slate-700 border border-slate-300 rounded-md hover:bg-slate-100"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Navigation Panel */}
        {mobileMenuOpen && (
          <nav className="lg:hidden mt-3 pt-3 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-medium">
            <button
              type="button"
              onClick={() => navigateTo('editor')}
              className={`px-3 py-2.5 rounded-md text-left border ${
                activeView === 'editor'
                  ? 'bg-[#12304a] text-white border-[#12304a]'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              Planilla Oficial
            </button>
            <button
              type="button"
              onClick={() => navigateTo('inventory')}
              className={`px-3 py-2.5 rounded-md text-left border ${
                activeView === 'inventory'
                  ? 'bg-[#12304a] text-white border-[#12304a]'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              Inventario POS
            </button>
            
            <button
              type="button"
              onClick={() => navigateTo('ledger')}
              className={`px-3 py-2.5 rounded-md text-left border ${activeView === 'ledger' ? 'bg-[#12304a] text-white border-[#12304a]' : 'bg-slate-50 text-slate-700 border-slate-200'}`}
            >
              Kardex Cronológico
            </button>
            <button
              type="button"
              onClick={() => navigateTo('monthly')}
              className={`px-3 py-2.5 rounded-md text-left border ${
                activeView === 'monthly'
                  ? 'bg-[#12304a] text-white border-[#12304a]'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              Reporte Mensual
            </button>
            <button
              type="button"
              onClick={() => navigateTo('settings')}
              className={`px-3 py-2.5 rounded-md text-left border ${
                activeView === 'settings'
                  ? 'bg-[#12304a] text-white border-[#12304a]'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              Configuración
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                handleLogout();
              }}
              className="px-3 py-2.5 rounded-md text-left border bg-white text-slate-600 border-slate-200 hover:text-[#12304a]"
            >
              Cerrar sesión
            </button>
          </nav>
        )}
      </header>

      {licenseInfo?.state === 'trial' && <div className="mx-3 sm:mx-6 mt-3 flex flex-wrap items-center justify-between gap-2 border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"><span>Prueba gratuita: {licenseInfo.remainingDays} día(s) restante(s) · vence {licenseInfo.expiresAt ? new Date(licenseInfo.expiresAt).toLocaleDateString('es-VE') : '—'}</span><a href="https://crm-sicoven.vercel.app/" target="_blank" rel="noreferrer" className="font-bold underline whitespace-nowrap">VER PLANES</a></div>}
      {licenseInfo && (licenseInfo.state === 'licensed' || licenseInfo.state === 'licensed_offline') && <div className="mx-3 sm:mx-6 mt-3 border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">Planilla Art.177 licenciada · {licenseInfo.state === 'licensed_offline' ? 'Validación offline' : 'Licencia activa'}</div>}
      <main className="flex-1 w-full max-w-[1440px] min-w-0 mx-auto px-3 sm:px-6 py-4 sm:py-5 space-y-4">
        <UsageInstructionsButton activeView={activeView} />
        {activeView === 'editor' && (
          <>
            {/* Workspace Toolbar */}
            <section
              aria-label="Herramientas de la planilla"
              className="bg-white border border-slate-200 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportExcel}
                    disabled={isExportingExcel}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>{isExportingExcel ? 'Generando...' : 'Exportar Excel'}</span>
                  </button>

                  

                  <button
                    type="button"
                    onClick={handleAddRow}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Agregar Fila</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveToHistory}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Save className="w-4 h-4" />
                    <span>Guardar</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleClearForm}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Limpiar</span>
                  </button>
                </div>

                {/* Live Search Filter */}
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filtrar código o descripción..."
                    aria-label="Filtrar artículos por código o descripción"
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#12304a]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 text-xs text-slate-600">
                <div className="flex flex-wrap items-center gap-5">
                  {/* Prominent Precio de Costo vs CPP Segmented Selector */}
                  <div className="inline-flex items-center gap-2">
                    <span className="font-semibold text-slate-800 whitespace-nowrap">
                      Costo en Planilla:
                    </span>
                    <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
                      <button
                        type="button"
                        onClick={() => handleCostBasisChange('precio_costo')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                          costBasis === 'precio_costo'
                            ? 'bg-white text-slate-950 shadow-xs'
                            : 'text-slate-600 hover:text-[#12304a]'
                        }`}
                      >
                        Precio de Costo
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCostBasisChange('cpp')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                          costBasis === 'cpp'
                            ? 'bg-white text-slate-950 shadow-xs'
                            : 'text-slate-600 hover:text-[#12304a]'
                        }`}
                      >
                        CPP
                      </button>
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoCalculate}
                      onChange={(e) => setAutoCalculate(e.target.checked)}
                      className="rounded border-slate-300 text-[#12304a] focus:ring-[#12304a]"
                    />
                    <span>Cálculo automático</span>
                  </label>

                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={exportOptions.includeTotalsRow}
                      onChange={(e) =>
                        setExportOptions((prev) => ({
                          ...prev,
                          includeTotalsRow: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 text-[#12304a] focus:ring-[#12304a]"
                    />
                    <span>Incluir fila TOTALES</span>
                  </label>

                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={exportOptions.padBlankRows}
                      onChange={(e) =>
                        setExportOptions((prev) => ({
                          ...prev,
                          padBlankRows: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 text-[#12304a] focus:ring-[#12304a]"
                    />
                    <span>Completar 27 filas</span>
                  </label>
                </div>

                {/* Clean unboxed summary metadata */}
                <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-[12px] text-slate-700">
                  <span>{activeRows.length} artículos</span>
                  <span aria-hidden="true">·</span>
                  <span>Entradas: {formatNumberVE(totals.entradas.costoTotal)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Salidas: {formatNumberVE(totals.salidas.costoTotal)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-950">
                    Inv. Final: {formatNumberVE(totals.inventarioFinal.costoTotal)}
                  </span>
                </div>
              </div>
            </section>

            {/* Quick POS Dispatch Bar right above the official sheet */}
            <QuickPosDispatchBar
              products={products}
              costBasis={costBasis}
              onQuickDispatch={handleQuickDispatch}
              onOpenInventoryModule={() => setActiveView('inventory')}
            />

            {feedback && (
              <div
                role="status"
                className="px-4 py-2 bg-[#12304a] text-white text-xs font-medium flex items-center justify-between"
              >
                <span>{feedback}</span>
              </div>
            )}

            {/* Official Non-Altered SENIAT Art. 177 Form Grid */}
            <OfficialPlanillaGrid
              header={doc.header}
              rows={doc.rows}
              visibleRowIds={visibleRowIds}
              includeTotalsRow={exportOptions.includeTotalsRow}
              onHeaderChange={handleHeaderChange}
              onRowFieldChange={handleRowFieldChange}
              onRetirosChange={handleRetirosChange}
              onTextChange={handleTextChange}
              onRecalculateRow={handleRecalculateRow}
              onDeleteRow={handleDeleteRow}
            />
          </>
        )}

        {activeView === 'inventory' && (
          <InventoryModuleView
            products={products}
            costBasis={costBasis}
            onCostBasisChange={handleCostBasisChange}
            onAddProduct={handleAddProduct}
            onImportInventory={handleImportInventory}
            onUpdateProduct={handleUpdateProduct}
            onDeleteProduct={handleDeleteProduct}
            onConvertUsdCosts={handleConvertUsdCosts}
          />
        )}

        {activeView === 'ledger' && <InventoryLedgerView products={products} />}

        {activeView === 'history' && (
          <SavedPeriodsView
            savedDocs={savedDocs}
            activeDocId={doc.id}
            onLoadDoc={(selected) => {
              setDoc({
                ...selected,
                header: {
                  ...selected.header,
                  empresa: selected.header.empresa || companySettings.empresa,
                  rif: selected.header.rif || companySettings.rif,
                },
              });
              setActiveView('editor');
              showFeedback(`Planilla de ${selected.header.empresa || companySettings.empresa || 'período'} cargada`);
            }}
            onDeleteDoc={(id) => {
              setSavedDocs((prev) => prev.filter((d) => d.id !== id));
            }}
            onExportPdf={handleExportSavedPdf}
            onExportExcel={handleExportSavedExcel}
            onPrint={handlePrintSaved}
            onShare={handleShareSaved}
            onCreateNew={() => {
              setDoc(
                createEmptyDocument({
                  empresa: companySettings.empresa,
                  rif: companySettings.rif,
                })
              );
              setActiveView('editor');
            }}
          />
        )}

        {activeView === 'monthly' && <MonthlyReportView savedDocs={savedDocs} products={products} />}

        {activeView === 'settings' && (
          <>
          <LicensePanel />
          <SettingsView
            settings={companySettings}
            currentPlanillaEmpresa={doc.header.empresa}
            currentPlanillaRif={doc.header.rif}
            sessionUser={sessionUser}
            onSaveSettings={handleSaveSettings}
            onLogout={handleLogout}
          />
          </>
        )}
      </main>
      <footer className="mt-auto bg-[#12304a] border-t border-[#0d2438] text-slate-200 px-4 sm:px-6 py-4">
        <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <PlanillaLogo dark className="h-7 w-auto max-w-[220px]" />
          <p className="text-xs text-[#a9bbcb] text-center sm:text-right">
            Control de Entradas y Salidas de Inventarios · Artículo 177 Reglamento de la Ley de ISLR
          </p>
        </div>
      </footer>
    </div>
  );
}
