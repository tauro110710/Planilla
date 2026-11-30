import React, { useEffect, useMemo, useState } from 'react';
import {
  FileDown,
  FileSpreadsheet,
  LogOut,
  Menu,
  Plus,
  Save,
  ScanLine,
  Search,
  RotateCcw,
  X,
} from 'lucide-react';
import { OfficialPlanillaGrid } from './components/OfficialPlanillaGrid';
import { ImageScannerView } from './components/ImageScannerView';
import { SavedPeriodsView } from './components/SavedPeriodsView';
import { InventoryModuleView } from './components/InventoryModuleView';
import { QuickPosDispatchBar } from './components/QuickPosDispatchBar';
import { LoginPage } from './components/LoginPage';
import { SettingsView } from './components/SettingsView';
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

type ActiveView = 'editor' | 'inventory' | 'scanner' | 'history' | 'settings';

export default function App() {
  const [sessionUser, setSessionUser] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [dataLoadError, setDataLoadError] = useState<string | null>(null);
  const [licenseInfo, setLicenseInfo] = useState<{expiresAt: string | null; remainingDays: number; expired: boolean; trialDays: number} | null>(null);
  const [licenseChecked, setLicenseChecked] = useState(false);
  const [licenseError, setLicenseError] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<ActiveView>('editor');
  const [companySettings, setCompanySettings] = useState<CompanySettings>({ empresa: '', rif: '', alwaysOverrideOnScan: true });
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

  const readStored = (value: unknown, fallback: unknown) => {
    if (typeof value !== 'string') return fallback;
    try { return JSON.parse(value); } catch { return fallback; }
  };
  const writeLocalDbState = async (key: string, value: unknown) => {
    const response = await fetch('/api/auth/app-data/' + key, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value }),
    });
    if (!response.ok) throw new Error('No se pudo guardar en SQLite local.');
  };

  useEffect(() => {
    fetch('/api/auth/session').then(r => r.json()).then(data => {
      if (data.authenticated && data.user?.username) setSessionUser(data.user.username);
    }).catch(() => {}).finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (!sessionUser) { setDataLoaded(false); return; }
    let cancelled = false;
    fetch('/api/auth/app-data').then(async response => {
      if (!response.ok) throw new Error('No se pudo cargar la base SQLite local.');
      const data = await response.json();
      if (cancelled) return;
      const state = data.state || {};
      const settings = readStored(state.company_settings, { empresa: '', rif: '', alwaysOverrideOnScan: true }) as CompanySettings;
      setCompanySettings(settings);
      setDoc(readStored(state.draft, createEmptyDocument(settings)) as PlanillaDocument);
      setSavedDocs(readStored(state.history, []) as PlanillaDocument[]);
      setProducts(readStored(state.inventory, []) as InventoryProduct[]);
      setCostBasis(readStored(state.cost_basis, 'cpp') as CostBasis);
      setAutoCalculate(readStored(state.auto_calculate, true) as boolean);
      setExportOptions(readStored(state.export_options, { includeTotalsRow: true, padBlankRows: true, minRowsPerSheet: 27 }) as ExportOptions);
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
    fetch('/api/licensing/license-status')
      .then(async response => {
        if (!response.ok) throw new Error('No se pudo verificar el estado de licencia local.');
        const data = await response.json();
        if (typeof data.expired !== 'boolean' || typeof data.remainingDays !== 'number') throw new Error('Respuesta de licencia inválida.');
        if (!cancelled) setLicenseInfo(data);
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

  const handleApplyExtracted = (
    extractedHeader: PlanillaHeader,
    extractedRows: PlanillaRow[],
    mode: 'replace' | 'append'
  ) => {
    setDoc((prev) => {
      if (mode === 'replace') {
        const empresa = companySettings.alwaysOverrideOnScan
          ? companySettings.empresa || extractedHeader.empresa || prev.header.empresa
          : extractedHeader.empresa || prev.header.empresa || companySettings.empresa;
        const rif = companySettings.alwaysOverrideOnScan
          ? companySettings.rif || extractedHeader.rif || prev.header.rif
          : extractedHeader.rif || prev.header.rif || companySettings.rif;

        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          header: {
            empresa,
            rif,
            periodoDesde: extractedHeader.periodoDesde || prev.header.periodoDesde,
            periodoHasta: extractedHeader.periodoHasta || prev.header.periodoHasta,
          },
          rows: extractedRows.length > 0 ? extractedRows : [createEmptyRow(0)],
        };
      }

      const existingFilled = prev.rows.filter(rowHasData);
      const empresa = companySettings.alwaysOverrideOnScan
        ? companySettings.empresa || prev.header.empresa || extractedHeader.empresa
        : prev.header.empresa || extractedHeader.empresa || companySettings.empresa;
      const rif = companySettings.alwaysOverrideOnScan
        ? companySettings.rif || prev.header.rif || extractedHeader.rif
        : prev.header.rif || extractedHeader.rif || companySettings.rif;

      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        header: {
          empresa,
          rif,
          periodoDesde: prev.header.periodoDesde || extractedHeader.periodoDesde,
          periodoHasta: prev.header.periodoHasta || extractedHeader.periodoHasta,
        },
        rows: [...existingFilled, ...extractedRows],
      };
    });
    setActiveView('editor');
    showFeedback(`Se importaron ${extractedRows.length} artículos desde la imagen`);
  };

  // POS Inventory Handlers
  const handleAddProduct = (
    newProd: Omit<InventoryProduct, 'id' | 'updatedAt' | 'cpp' | 'entradas'>
  ) => {
    const id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `prod-${Date.now()}`;
    const today = new Date().toISOString().slice(0, 10);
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
            ? [
                {
                  id: p.entradas[0]?.id ?? `init-${p.id}`,
                  fecha: p.entradas[0]?.fecha ?? new Date().toISOString().slice(0, 10),
                  unidades: nextStock > 0 ? nextStock : 1,
                  costoUnitario: nextCostoUnit,
                  nota: p.entradas[0]?.nota ?? 'Costo base',
                },
              ]
            : p.entradas;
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
    const today = new Date().toISOString().slice(0, 10);
    setProducts((prev) => {
      const nextProducts = prev.map((p) => {
        if (p.id !== productId) return p;
        const newBatch: ProductEntryBatch = {
          id: `ent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          fecha: today,
          unidades: round2(unidades),
          costoUnitario: round2(costoUnitario),
          nota,
        };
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

  const handleDeleteProduct = (id: string) => {
    setProducts((prev) => prev.filter((p) => p.id !== id));
  };

  const handleImportFromPlanilla = () => {
    const extracted = extractProductsFromPlanillaRows(doc.rows);
    if (extracted.length === 0) return;

    setProducts((prev) => {
      const existingKeys = new Set(
        prev.map((p) => `${p.codigo.toLowerCase()}::${p.descripcion.toLowerCase()}`)
      );
      const unique = extracted.filter(
        (item) =>
          !existingKeys.has(
            `${item.codigo.toLowerCase()}::${item.descripcion.toLowerCase()}`
          )
      );
      return [...unique, ...prev];
    });
    showFeedback(`Se importaron ${extracted.length} artículos de la planilla al catálogo POS`);
  };

  const applyStockUpdates = (items: DispatchLineRequest[]) => {
    const today = new Date().toISOString().slice(0, 10);
    setProducts((prev) => {
      const nextProducts = prev.map((p) => {
        if (p.categoria === 'Servicios') return p;
        const matching = items.filter((i) => i.product.id === p.id);
        if (matching.length === 0) return p;

        let nextStock = p.stock;
        let nextCostoUnit = p.costoUnit;
        let nextEntradas = [...p.entradas];

        for (const m of matching) {
          if (m.section === 'entradas') {
            nextEntradas.push({
              id: `disp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              fecha: today,
              unidades: m.quantity,
              costoUnitario: m.unitCost,
              nota: 'Despacho a Entradas',
            });
            nextCostoUnit = round2(m.unitCost);
            nextStock = round2(nextStock + m.quantity);
          } else if (
            m.section === 'salidas' ||
            m.section === 'autoconsumo' ||
            m.section === 'retiros'
          ) {
            nextStock = round2(Math.max(0, nextStock - m.quantity));
          } else if (m.section === 'existenciaInicial') {
            if (nextEntradas.length === 0) {
              nextEntradas.push({
                id: `ei-${Date.now()}`,
                fecha: today,
                unidades: m.quantity,
                costoUnitario: m.unitCost,
                nota: 'Existencia inicial',
              });
            }
            nextStock = round2(m.quantity);
          } else if (m.section === 'inventarioFinal') {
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
    const response = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Credenciales incorrectas.');
    setSessionUser(result.username);
  };

  const handleSetupAdmin = async (username: string, password: string) => {
    const response = await fetch('/api/auth/setup-admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudo crear administrador.');
    setSessionUser(result.username);
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setSessionUser(null);
    setDataLoaded(false);
  };

  if (!authChecked) return <div className="min-h-screen flex items-center justify-center text-sm text-slate-600">Verificando sesión local...</div>;
  if (!sessionUser) return <LoginPage onLogin={handleLogin} onSetupAdmin={handleSetupAdmin} />;
  if (dataLoadError && sessionUser && !dataLoaded) return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white border border-red-200 p-7 text-center space-y-4">
        <h1 className="text-xl font-bold">No se pudo leer la base SQLite local</h1>
        <p className="text-sm text-slate-600">{dataLoadError}</p>
        <p className="text-xs text-slate-500">No se abrirá la aplicación con valores iniciales ni datos de demostración.</p>
        <button type="button" onClick={() => window.location.reload()} className="inline-flex w-full justify-center px-4 py-3 bg-slate-900 text-white text-sm font-semibold rounded-md">Reintentar lectura</button>
        <button type="button" onClick={handleLogout} className="text-sm text-slate-600 underline">Cerrar sesión</button>
      </div>
    </div>
  );
  if (sessionUser && !licenseChecked) return <div className="min-h-screen flex items-center justify-center text-sm text-slate-600">Verificando prueba/licencia local...</div>;
  if (sessionUser && licenseError) return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white border border-amber-200 p-7 text-center space-y-4">
        <h1 className="text-xl font-bold">No se pudo verificar la licencia</h1>
        <p className="text-sm text-slate-600">{licenseError}</p>
        <p className="text-xs text-slate-500">Por seguridad, Planilla no abrirá los módulos hasta confirmar el estado de la prueba o licencia. Sus datos SQLite permanecen en este equipo.</p>
        <button type="button" onClick={() => window.location.reload()} className="inline-flex w-full justify-center px-4 py-3 bg-slate-900 text-white text-sm font-semibold rounded-md">Reintentar verificación</button>
        <button type="button" onClick={handleLogout} className="text-sm text-slate-600 underline">Cerrar sesión</button>
      </div>
    </div>
  );
  if (licenseInfo?.expired) return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white border border-slate-200 p-7 text-center space-y-4">
        <h1 className="text-xl font-bold">Prueba de Planilla 177 finalizada</h1>
        <p className="text-sm text-slate-600">La prueba de 5 días ha vencido. Sus datos permanecen en esta computadora, dentro de SQLite local.</p>
        <a href="https://crm-sicoven.vercel.app/" target="_blank" rel="noreferrer" className="inline-flex w-full justify-center px-4 py-3 bg-slate-900 text-white text-sm font-semibold rounded-md">VER PLANES</a>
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
          <button
            type="button"
            onClick={() => navigateTo('editor')}
            className="text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-slate-900"
          >
            Planilla 177
          </button>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => navigateTo('editor')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                activeView === 'editor'
                  ? 'text-slate-950 border-slate-950'
                  : 'border-transparent hover:text-slate-950'
              }`}
            >
              Planilla Oficial
            </button>
            <button
              type="button"
              onClick={() => navigateTo('inventory')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                activeView === 'inventory'
                  ? 'text-slate-950 border-slate-950'
                  : 'border-transparent hover:text-slate-950'
              }`}
            >
              Inventario POS
            </button>
            <button
              type="button"
              onClick={() => navigateTo('scanner')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                activeView === 'scanner'
                  ? 'text-slate-950 border-slate-950'
                  : 'border-transparent hover:text-slate-950'
              }`}
            >
              Escanear Imagen
            </button>
            <button
              type="button"
              onClick={() => navigateTo('history')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                activeView === 'history'
                  ? 'text-slate-950 border-slate-950'
                  : 'border-transparent hover:text-slate-950'
              }`}
            >
              Historial
            </button>
            <button
              type="button"
              onClick={() => navigateTo('settings')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                activeView === 'settings'
                  ? 'text-slate-950 border-slate-950'
                  : 'border-transparent hover:text-slate-950'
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
              className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Salir</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              className="inline-flex items-center gap-2 px-3 sm:px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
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
                  ? 'bg-slate-900 text-white border-slate-900'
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
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              Inventario POS
            </button>
            <button
              type="button"
              onClick={() => navigateTo('scanner')}
              className={`px-3 py-2.5 rounded-md text-left border ${
                activeView === 'scanner'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              Escanear Imagen
            </button>
            <button
              type="button"
              onClick={() => navigateTo('history')}
              className={`px-3 py-2.5 rounded-md text-left border ${
                activeView === 'history'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              Historial
            </button>
            <button
              type="button"
              onClick={() => navigateTo('settings')}
              className={`px-3 py-2.5 rounded-md text-left border ${
                activeView === 'settings'
                  ? 'bg-slate-900 text-white border-slate-900'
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
              className="px-3 py-2.5 rounded-md text-left border bg-white text-slate-600 border-slate-200 hover:text-slate-950"
            >
              Cerrar sesión
            </button>
          </nav>
        )}
      </header>

      {licenseInfo && <div className="mx-3 sm:mx-6 mt-3 flex flex-wrap items-center justify-between gap-2 border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"><span>Prueba gratuita: {licenseInfo.remainingDays} día(s) restante(s) · vence {licenseInfo.expiresAt ? new Date(licenseInfo.expiresAt).toLocaleDateString('es-VE') : '—'}</span><a href="https://crm-sicoven.vercel.app/" target="_blank" rel="noreferrer" className="font-bold underline whitespace-nowrap">VER PLANES</a></div>}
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
                    onClick={() => setActiveView('scanner')}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <ScanLine className="w-4 h-4" />
                    <span>Subir Imagen (OCR)</span>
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
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-slate-900"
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
                            : 'text-slate-600 hover:text-slate-950'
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
                            : 'text-slate-600 hover:text-slate-950'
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
                      className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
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
                      className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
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
                      className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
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
                className="px-4 py-2 bg-slate-900 text-white text-xs font-medium flex items-center justify-between"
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

        {activeView === 'scanner' && (
          <ImageScannerView
            onApplyExtracted={handleApplyExtracted}
            onCancel={() => setActiveView('editor')}
          />
        )}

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

        {activeView === 'settings' && (
          <SettingsView
            settings={companySettings}
            currentPlanillaEmpresa={doc.header.empresa}
            currentPlanillaRif={doc.header.rif}
            sessionUser={sessionUser}
            onSaveSettings={handleSaveSettings}
            onLogout={handleLogout}
          />
        )}
      </main>
    </div>
  );
}
