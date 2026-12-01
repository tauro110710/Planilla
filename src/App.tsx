import React, { useEffect, useMemo, useState } from 'react';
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
  extractProductsFromPlanillaRows,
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
  const writeLocalDbState = async (key: string, value: unknown) => {
    if (!window.planillaDesktop) throw new Error('Backend local integrado no disponible.');
    const previous = localStateWriteQueues.get(key) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(async () => {
      await window.planillaDesktop!.dataSave(key, value);
    });
    localStateWriteQueues.set(key, current);
    try {
      await current;
    } finally {
      if (localStateWriteQueues.get(key) === current) localStateWriteQueues.delete(key);
    }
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

  const recordLedgerMovement = async (product: InventoryProduct, type: 'receipt' | 'sale' | 'consumption' | 'withdrawal' | 'adjustment_in' | 'adjustment_out', quantity: number, unitCost: number, movementDate: string, note?: string, movementId?: string, sourceDocument?: string) => {
    if (!window.planillaDesktop || !Number.isFinite(quantity) || quantity <= 0) return;
    try {
      const ledger = await window.planillaDesktop.ledgerList();
      if (!ledger.baselines.some((baseline) => baseline.product_id === product.id)) { setFeedback('Movimiento POS aplicado, pero el Kardex de este producto aún no está activo. Registre su apertura conciliada para comenzar el seguimiento.'); return; }
      await window.planillaDesktop.ledgerAddMovement({id:movementId || `pos-${Date.now()}-${Math.random().toString(36).slice(2,8)}`,productId:product.id,date:movementDate,type,quantity:round2(quantity),unitCost:round2(unitCost),note:note||'Movimiento POS',sourceDocument:sourceDocument || 'POS / Inventario'});
    } catch (error) {
      setFeedback(error instanceof Error ? 'Stock POS guardado, pero no se pudo registrar en Kardex: '+error.message : 'Stock POS guardado, pero falló el Kardex.');
    }
  };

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
  const handleAddProduct = (
    newProd: Omit<InventoryProduct, 'id' | 'updatedAt' | 'cpp' | 'entradas'>
  ) => {
    const id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `prod-${Date.now()}`;
    const today = localDateISO();
    const entradas: ProductEntryBatch[] =
      newProd.stock > 0
        ? [
            {
              id: `init-${id}`,
              fecha: today,
              unidades: newProd.stock,
              costoUnitario: newProd.costoUnit,
              nota: 'Stock inicial',
            },
          ]
        : [];

    const created: InventoryProduct = {
      ...newProd,
      id,
      entradas,
      cpp: computeProductCPP(entradas, newProd.costoUnit),
      updatedAt: new Date().toISOString(),
    };
    setProducts((prev) => [created, ...prev]);
    showFeedback(`Producto "${created.descripcion}" registrado en Inventario POS`);
  };

  const handleUpdateProduct = (id: string, patch: Partial<InventoryProduct>) => {
    setProducts((prev) => {
      const nextProducts = prev.map((p) => {
        if (p.id !== id) return p;
        const nextCostoUnit =
          patch.costoUnit !== undefined ? patch.costoUnit : p.costoUnit;
        const nextStock = patch.stock !== undefined ? patch.stock : p.stock;
        const nextEntradas =
          p.entradas.length <= 1 && (patch.costoUnit !== undefined || patch.stock !== undefined)
            ? nextStock > 0
              ? [
                  {
                    id: p.entradas[0]?.id ?? `init-${p.id}`,
                    fecha: p.entradas[0]?.fecha ?? localDateISO(),
                    unidades: nextStock,
                    costoUnitario: nextCostoUnit,
                    nota: p.entradas[0]?.nota ?? 'Costo base',
                  },
                ]
              : []
            : p.entradas;
        if (patch.stock !== undefined && round2(patch.stock - p.stock) !== 0) {
          const delta=round2(patch.stock-p.stock);
          void recordLedgerMovement(p,delta>0?'adjustment_in':'adjustment_out',Math.abs(delta),patch.costoUnit??p.costoUnit,localDateISO(),'Ajuste manual desde ficha de inventario');
        }
        return {
          ...p,
          ...patch,
          entradas: nextEntradas,
          cpp: computeProductCPP(nextEntradas, nextCostoUnit),
          updatedAt: new Date().toISOString(),
        };
      });

      setDoc((prevDoc) => ({
        ...prevDoc,
        updatedAt: new Date().toISOString(),
        rows: syncPlanillaWithCostBasis(prevDoc.rows, nextProducts, costBasis),
      }));

      return nextProducts;
    });
    showFeedback('Producto y planilla actualizados');
  };

  const handleRegisterEntry = (
    productId: string,
    unidades: number,
    costoUnitario: number,
    nota?: string
  ) => {
    const today = localDateISO();
    setProducts((prev) => {
      const nextProducts = prev.map((p) => {
        if (p.id !== productId) return p;
        const batchId = `ent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const newBatch: ProductEntryBatch = {
          id: batchId,
          fecha: today,
          unidades: round2(unidades),
          costoUnitario: round2(costoUnitario),
          nota,
        };
        void recordLedgerMovement(p,'receipt',round2(unidades),round2(costoUnitario),today,nota||'Entrada POS',`entry-${batchId}`,`Entrada POS · ${batchId}`);
        const nextEntradas = [...p.entradas, newBatch];
        const nextCpp = computeProductCPP(nextEntradas, costoUnitario);
        return {
          ...p,
          stock: round2(p.stock + unidades),
          costoUnit: round2(costoUnitario), // Último precio de costo
          cpp: nextCpp,
          entradas: nextEntradas,
          updatedAt: new Date().toISOString(),
        };
      });

      setDoc((prevDoc) => ({
        ...prevDoc,
        updatedAt: new Date().toISOString(),
        rows: syncPlanillaWithCostBasis(prevDoc.rows, nextProducts, costBasis),
      }));

      return nextProducts;
    });
    showFeedback('Entrada registrada: CPP y planilla recalculados automáticamente');
  };

  const handleLedgerMovementApplied = (productId: string, type: 'receipt' | 'sale' | 'consumption' | 'withdrawal' | 'adjustment_in' | 'adjustment_out', quantity: number, unitCost: number, movementDate: string, note?: string) => {
    setProducts((prev) => {
      const nextProducts = prev.map((product) => {
        if (product.id !== productId) return product;
        const increases = type === 'receipt' || type === 'adjustment_in';
        const stock = round2(product.stock + (increases ? quantity : -quantity));
        const incoming = increases ? [{
          id: `kardex-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
          fecha: movementDate,
          unidades: round2(quantity),
          costoUnitario: round2(unitCost || product.costoUnit),
          nota: note || (type === 'receipt' ? 'Entrada registrada en Kardex' : 'Ajuste positivo Kardex'),
        }] : [];
        const entradas = [...product.entradas, ...incoming];
        const nextCost = increases && unitCost > 0 ? round2(unitCost) : product.costoUnit;
        return {...product, stock, entradas, costoUnit: nextCost, cpp: computeProductCPP(entradas,nextCost), updatedAt:new Date().toISOString()};
      });
      setDoc((prevDoc) => ({...prevDoc, updatedAt:new Date().toISOString(), rows:syncPlanillaWithCostBasis(prevDoc.rows,nextProducts,costBasis)}));
      return nextProducts;
    });
  };

  const handleDeleteProduct = (id: string) => {
    setProducts((prev) => prev.filter((p) => p.id !== id));
  };

  const handleImportFromPlanilla = () => {
    const extracted = extractProductsFromPlanillaRows(doc.rows);
    if (extracted.length === 0) return;

    const isSameProduct = (a: InventoryProduct, b: InventoryProduct) => {
      const codeA = a.codigo.trim().toLowerCase();
      const codeB = b.codigo.trim().toLowerCase();
      if (codeA && codeB) return codeA === codeB;
      const descA = a.descripcion.trim().toLowerCase();
      const descB = b.descripcion.trim().toLowerCase();
      return Boolean(descA && descB && descA === descB);
    };
    const unique = extracted.filter((item, index) =>
      !products.some((p) => isSameProduct(p, item)) &&
      !extracted.slice(0, index).some((p) => isSameProduct(p, item))
    );
    setProducts((prev) => {
      const newItems = unique.filter((item) => !prev.some((p) => isSameProduct(p, item)));
      return [...newItems, ...prev];
    });
    showFeedback(
      unique.length > 0
        ? `Se importaron ${unique.length} artículos nuevos al catálogo POS`
        : 'No había artículos nuevos para importar: todos ya existen en el catálogo POS'
    );
  };
  const applyStockUpdates = (items: DispatchLineRequest[]) => {
    const today = localDateISO();
    setProducts((prev) => {
      const nextProducts = prev.map((p) => {
        if (p.categoria.trim().toLowerCase() === 'servicios') return p;
        const matching = items.filter((i) => i.product.id === p.id);
        if (matching.length === 0) return p;

        let nextStock = p.stock;
        let nextCostoUnit = p.costoUnit;
        let nextEntradas = [...p.entradas];

        for (const m of matching) {
          const ledgerType=m.section==='entradas'?'receipt':m.section==='salidas'?'sale':m.section==='autoconsumo'?'consumption':m.section==='retiros'?'withdrawal':null;
          if(ledgerType && m.section !== 'entradas') void recordLedgerMovement(p,ledgerType,m.quantity,m.unitCost,today,'Movimiento transferido desde Planilla Oficial · '+m.section);
          if (m.section === 'entradas') {
            const batchId = `disp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            nextEntradas.push({
              id: batchId,
              fecha: today,
              unidades: m.quantity,
              costoUnitario: m.unitCost,
              nota: 'Despacho a Entradas',
            });
            void recordLedgerMovement(p,'receipt',m.quantity,m.unitCost,today,'Movimiento transferido desde Planilla Oficial · entradas',`planilla-entry-${batchId}`,`Planilla Oficial · ${batchId}`);
            nextCostoUnit = round2(m.unitCost);
            nextStock = round2(nextStock + m.quantity);
          } else if (
            m.section === 'salidas' ||
            m.section === 'autoconsumo' ||
            m.section === 'retiros'
          ) {
            nextStock = round2(nextStock - m.quantity);
          } else if (m.section === 'existenciaInicial') {
            const stockDelta=round2(m.quantity-nextStock);
            if(stockDelta!==0) void recordLedgerMovement(p,stockDelta>0?'adjustment_in':'adjustment_out',Math.abs(stockDelta),m.unitCost,today,'Reconciliación desde existencia inicial de Planilla');
            // Replace the prior opening-stock batch instead of leaving its old quantity in CPP.
            nextEntradas = nextEntradas.filter(
              (batch) => !['Stock inicial', 'Existencia inicial', 'Costo base'].includes(batch.nota ?? '')
            );
            if (m.quantity > 0) {
              nextEntradas.unshift({
                id: `ei-${Date.now()}`,
                fecha: today,
                unidades: m.quantity,
                costoUnitario: m.unitCost,
                nota: 'Existencia inicial',
              });
            }
            nextStock = round2(m.quantity);
          } else if (m.section === 'inventarioFinal') {
            const stockDelta=round2(m.quantity-nextStock);
            if(stockDelta!==0) void recordLedgerMovement(p,stockDelta>0?'adjustment_in':'adjustment_out',Math.abs(stockDelta),m.unitCost,today,'Reconciliación desde inventario final de Planilla');
            nextStock = round2(m.quantity);
          }
        }

        const nextCpp = computeProductCPP(nextEntradas, nextCostoUnit);

        return {
          ...p,
          stock: nextStock,
          costoUnit: nextCostoUnit,
          cpp: nextCpp,
          entradas: nextEntradas,
          updatedAt: new Date().toISOString(),
        };
      });
      return nextProducts;
    });
  };

  const handleDispatchToPlanilla = (
    items: DispatchLineRequest[],
    options: { mergeByProduct: boolean; updateCatalogStock: boolean }
  ) => {
    if (options.updateCatalogStock) {
      const requestedByProduct = new Map<string, number>();
      for (const item of items) {
        if (['salidas', 'autoconsumo', 'retiros'].includes(item.section)) {
          requestedByProduct.set(item.product.id, (requestedByProduct.get(item.product.id) ?? 0) + item.quantity);
        }
      }
      const insufficient = items.find((item) => {
        const total = requestedByProduct.get(item.product.id);
        return total !== undefined && total > item.product.stock;
      });
      if (insufficient) {
        showFeedback(`Stock insuficiente para "${insufficient.product.descripcion}". Disponible: ${formatNumberVE(insufficient.product.stock)}`);
        return;
      }
    }
    setDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      rows: applyDispatchToRows(prev.rows, items, {
        mergeByProduct: options.mergeByProduct,
        autoCalculateFinal: autoCalculate,
        costBasis,
        products,
      }),
    }));

    if (options.updateCatalogStock) {
      applyStockUpdates(items);
    }

    setActiveView('editor');
    showFeedback(
      `Se registraron ${items.length} artículo(s) desde Inventario POS en la planilla oficial`
    );
  };

  const handleQuickDispatch = (item: DispatchLineRequest) => {
    if (
      ['salidas', 'autoconsumo', 'retiros'].includes(item.section) &&
      item.quantity > item.product.stock
    ) {
      showFeedback(
        `Stock insuficiente para "${item.product.descripcion}". Disponible: ${formatNumberVE(item.product.stock)}`
      );
      return;
    }
    setDoc((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      rows: applyDispatchToRows(prev.rows, [item], {
        mergeByProduct: true,
        autoCalculateFinal: autoCalculate,
        costBasis,
        products,
      }),
    }));
    applyStockUpdates([item]);
    showFeedback(`"${item.product.descripcion}" registrado en la planilla`);
  };

  const handleExportPdf = () => {
    exportPlanillaToPdf(doc, exportOptions);
    showFeedback('Archivo PDF descargado');
  };

  const handleExportExcel = async () => {
    setIsExportingExcel(true);
    try {
      await exportPlanillaToExcel(doc, exportOptions);
      showFeedback('Archivo Excel (.xlsx) descargado');
    } finally {
      setIsExportingExcel(false);
    }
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
            hasPlanillaRows={activeRows.length > 0}
            onAddProduct={handleAddProduct}
            onUpdateProduct={handleUpdateProduct}
            onRegisterEntry={handleRegisterEntry}
            onDeleteProduct={handleDeleteProduct}
            onImportFromPlanilla={handleImportFromPlanilla}
            onDispatchToPlanilla={handleDispatchToPlanilla}
          />
        )}

        {activeView === 'ledger' && <InventoryLedgerView products={products} onMovementApplied={handleLedgerMovementApplied} />}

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

        {activeView === 'monthly' && <MonthlyReportView savedDocs={savedDocs} />}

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
