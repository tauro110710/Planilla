import React, { useMemo, useState } from 'react';
import * as ExcelJS from 'exceljs';
import { Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { PlanillaIcon } from './PlanillaLogo';
import { InventoryProduct, ProductCategory } from '../types/planilla';

export type ImportedInventoryRow = Omit<InventoryProduct, 'id' | 'updatedAt' | 'cpp' | 'entradas'>;

interface Props {
  products: InventoryProduct[];
  onImport: (rows: ImportedInventoryRow[]) => void;
  onClose: () => void;
}

const REQUIRED = ['Codigo', 'Descripcion', 'Cantidad', 'Costo', 'Precio'];
const HEADERS = ['Codigo', 'Descripcion', 'Categoria', 'Cantidad', 'Costo', 'Precio'];

const normalize = (v: unknown) => String(v ?? '').replace(/^\uFEFF/, '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\s_-]+/g, '');
const aliases: Record<string, string[]> = {
  codigo: ['codigo', 'cod', 'sku', 'referencia', 'ref', 'idproducto'],
  descripcion: ['descripcion', 'producto', 'nombre', 'articulo', 'detalle'],
  categoria: ['categoria', 'tipo', 'rubro', 'familia'],
  cantidad: ['cantidad', 'stock', 'existencia', 'unidades', 'cant'],
  costo: ['costo', 'preciocosto', 'costounitario', 'costounit', 'costocompra'],
  precio: ['precio', 'precioventa', 'venta', 'pventa', 'preciounitario'],
};

function parseNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let s = String(value ?? '').trim().replace(/\s+/g, '');
  if (!s) return null;
  const negative = s.startsWith('(') && s.endsWith(')');
  if (negative) s = s.slice(1, -1);
  if (!/^[+-]?[\d.,]+$/.test(s)) return null;
  const sign = s.startsWith('-') ? -1 : 1;
  s = s.replace(/^[+-]/, '');
  const commas = (s.match(/,/g) || []).length;
  const dots = (s.match(/\./g) || []).length;
  let normalized = s;
  if (commas && dots) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      const parts = s.split(',');
      if (parts.length !== 2 || !/^\d{1,3}(?:\.\d{3})+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) return null;
      normalized = parts[0].replace(/\./g, '') + '.' + parts[1];
    } else {
      const parts = s.split('.');
      if (parts.length !== 2 || !/^\d{1,3}(?:,\d{3})+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) return null;
      normalized = parts[0].replace(/,/g, '') + '.' + parts[1];
    }
  } else if (commas > 1) {
    if (!/^\d{1,3}(?:,\d{3})+$/.test(s)) return null;
    normalized = s.replace(/,/g, '');
  } else if (dots > 1) {
    if (!/^\d{1,3}(?:\.\d{3})+$/.test(s)) return null;
    normalized = s.replace(/\./g, '');
  } else if (commas === 1) {
    const [whole, decimal] = s.split(',');
    if (!decimal || !/^\d+$/.test(decimal) || (whole && !/^\d+$/.test(whole))) return null;
    normalized = (whole || '0') + '.' + decimal;
  } else if (dots === 1) {
    const [whole, decimal] = s.split('.');
    if (!decimal || !/^\d+$/.test(decimal) || (whole && !/^\d+$/.test(whole))) return null;
    normalized = whole && !whole.startsWith('0') && decimal.length === 3 && whole.length <= 3
      ? whole + decimal
      : (whole || '0') + '.' + decimal;
  }
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  return negative ? -Math.abs(n) : sign * n;
}

function parseCSV(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  row.push(cell);
  if (row.some(c => c.trim()) || rows.length === 0) rows.push(row);
  return rows;
}

const categoryOf = (value: unknown): ProductCategory => {
  const v = String(value ?? '').trim();
  return v || 'General';
};

export const InventoryImportModal: React.FC<Props> = ({ products, onImport, onClose }) => {
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ImportedInventoryRow[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [costCurrency, setCostCurrency] = useState<'BS' | 'USD'>('BS');
  const existingCodes = useMemo(() => new Set(products.map(p => normalize(p.codigo)).filter(Boolean)), [products]);

  const downloadTemplate = async (kind: 'xlsx' | 'csv') => {
    if (kind === 'csv') {
      const csv = HEADERS.join(';') + '\r\n' + ['001;Ejemplo de producto;General;10;2,50;4,00'].join('');
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
      saveBlob(blob, 'Plantilla-Inventario.csv');
      return;
    }
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Inventario');
    ws.addRow(HEADERS);
    ws.addRow(['001', 'Ejemplo de producto', 'General', 10, 2.5, 4]);
    ws.getRow(1).font = { bold: true };
    const buffer = await wb.xlsx.writeBuffer();
    saveBlob(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Plantilla-Inventario.xlsx');
  };

  const readFile = async (file: File) => {
    setBusy(true); setFileName(file.name); setRows([]); setErrors([]); setNotice('');
    try {
      let matrix: unknown[][];
      if (file.name.toLowerCase().endsWith('.csv')) {
        const csvText = await file.text();
        const firstLine = csvText.split(/\r?\n/, 1)[0] ?? '';
        const delimiter = firstLine.includes(';') ? ';' : firstLine.includes('\t') ? '\t' : ',';
        matrix = parseCSV(csvText, delimiter);
      } else if (file.name.toLowerCase().endsWith('.xlsx')) {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await file.arrayBuffer());
        const ws = wb.worksheets[0];
        if (!ws) throw new Error('El libro no contiene hojas de cálculo.');
        matrix = [];
        ws.eachRow({ includeEmpty: false }, (row) => {
          const values: unknown[] = [];
          for (let column = 1; column <= row.cellCount; column++) {
            const value = row.getCell(column).value as any;
            values.push(value?.text ?? value?.result ?? (value?.richText ? value.richText.map((part: any) => part.text).join('') : value) ?? '');
          }
          matrix.push(values);
        });
      } else { throw new Error('Formato no compatible. Use Excel .xlsx o CSV.'); }
      const headerIndex = matrix.findIndex(row => {
        const values = row.map(normalize);
        return aliases.codigo.some(a => values.includes(normalize(a))) && aliases.descripcion.some(a => values.includes(normalize(a)));
      });
      if (headerIndex < 0) throw new Error('No encontramos una fila de encabezados que incluya Codigo y Descripcion. Descargue y use la plantilla.');
      const header = matrix[headerIndex].map(normalize);
      const col = (key: keyof typeof aliases) => header.findIndex(h => aliases[key].some(a => normalize(a) === h));
      const idx = { codigo: col('codigo'), descripcion: col('descripcion'), categoria: col('categoria'), cantidad: col('cantidad'), costo: col('costo'), precio: col('precio') };
      const missing = REQUIRED.filter(k => idx[k.toLowerCase() as keyof typeof idx] < 0);
      if (missing.length) throw new Error('Faltan columnas obligatorias: ' + missing.join(', ') + '. Use la plantilla descargable.');
      const parsed: ImportedInventoryRow[] = [];
      const errs: string[] = [];
      const seen = new Set<string>();
      for (let i = headerIndex + 1; i < matrix.length; i++) {
        const r = matrix[i] ?? [];
        if (!r.some(v => String(v ?? '').trim())) continue;
        const codigo = String(r[idx.codigo] ?? '').trim();
        const descripcion = String(r[idx.descripcion] ?? '').trim();
        const cantidad = parseNumber(r[idx.cantidad]);
        const costo = parseNumber(r[idx.costo]);
        const precio = parseNumber(r[idx.precio]);
        const line = i + 1;
        const problems: string[] = [];
        if (!codigo) problems.push('Codigo vacío');
        if (!descripcion) problems.push('Descripcion vacía');
        if (cantidad === null || cantidad < 0) problems.push('Cantidad inválida');
        if (costo === null || costo < 0) problems.push('Costo inválido');
        if (precio === null || precio < 0) problems.push('Precio inválido');
        const key = normalize(codigo);
        if (key && seen.has(key)) problems.push('Código repetido en el archivo');
        if (key && existingCodes.has(key)) problems.push('Código ya existe en inventario (se omitirá)');
        if (problems.length) { errs.push('Fila ' + line + ': ' + problems.join('; ')); continue; }
        seen.add(key);
        parsed.push({ codigo, descripcion, categoria: idx.categoria >= 0 ? categoryOf(r[idx.categoria]) : 'General', stock: cantidad!, costoUnit: costCurrency === 'USD' ? 0 : costo!, precioVenta: precio!, costoMoneda: costCurrency, costoUsdOriginal: costCurrency === 'USD' ? costo! : undefined, conversionPendiente: costCurrency === 'USD' });
      }
      setRows(parsed); setErrors(errs);
      setNotice(parsed.length ? 'Vista previa lista. Confirme para registrar los artículos.' : 'No hay filas válidas para importar.');
    } catch (error) {
      setErrors([error instanceof Error ? error.message : 'No se pudo leer el archivo.']);
    } finally { setBusy(false); }
  };

  return <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-3 sm:p-6">
    <div className="bg-white w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-xl shadow-2xl">
      <header className="flex items-start justify-between gap-3 p-4 sm:p-5 border-b">
        <div className="flex items-start gap-3 min-w-0"><PlanillaIcon className="w-8 h-8 rounded-md shrink-0 mt-0.5" /><div className="min-w-0"><h2 className="text-base font-bold text-[#12304a]">Importar inventario desde Excel / CSV</h2><p className="text-xs text-slate-600 mt-1">Prepare el archivo con estos encabezados (los encabezados equivalentes también se reconocen).</p></div></div>
        <button onClick={onClose} aria-label="Cerrar" className="p-1 text-slate-500 hover:text-slate-900"><X className="w-5 h-5"/></button>
      </header>
      <div className="p-4 sm:p-5 space-y-4">
        <section className="border border-slate-200 rounded-lg p-3 space-y-2"><h3 className="text-sm font-bold text-slate-900">¿En qué moneda están los costos del archivo?</h3><p className="text-xs text-slate-600">Esta elección aplica a todos los costos importados. Si ya están expresados en bolívares, seleccione Bs y no ejecute después la conversión USD.</p><div className="flex flex-wrap gap-3 text-sm"><label className="inline-flex items-center gap-2"><input type="radio" name="inventory-cost-currency" checked={costCurrency==='BS'} onChange={()=>{setCostCurrency('BS');setRows([]);setFileName('');setNotice('Moneda cambiada. Seleccione nuevamente el archivo para validar los costos con esta moneda.');}}/>Bolívares (Bs)</label><label className="inline-flex items-center gap-2"><input type="radio" name="inventory-cost-currency" checked={costCurrency==='USD'} onChange={()=>{setCostCurrency('USD');setRows([]);setFileName('');setNotice('Moneda cambiada. Seleccione nuevamente el archivo para validar los costos con esta moneda.');}}/>Dólares (USD)</label></div>{costCurrency==='USD'&&<p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">Los costos quedarán pendientes de conversión. No podrán incluirse en la planilla ni registrarse como EXISTENCIA INICIAL hasta asignar una tasa individual en Bs/USD.</p>}</section>
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-sm text-blue-950">
          <strong>Columnas del archivo</strong>
          <p className="text-xs mt-1">Obligatorias: <b>Codigo, Descripcion, Cantidad, Costo y Precio.</b> Categoria es opcional. Se permiten columnas adicionales.</p>
          <div className="overflow-x-auto mt-2"><table className="w-full text-xs border-collapse"><thead><tr>{HEADERS.map(h=><th key={h} className="text-left border border-blue-200 bg-blue-100 p-2 whitespace-nowrap">{h}</th>)}</tr></thead><tbody><tr>{['001','Producto de ejemplo','General','10','2,50','4,00'].map((v,i)=><td key={i} className="border border-blue-200 p-2 whitespace-nowrap">{v}</td>)}</tr></tbody></table></div>
          <div className="flex flex-wrap gap-2 mt-3"><button type="button" onClick={()=>void downloadTemplate('xlsx')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-[#1e6da4] hover:bg-[#12304a] text-white text-xs font-semibold transition-colors"><Download size={14}/> Descargar plantilla Excel</button><button type="button" onClick={()=>void downloadTemplate('csv')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-white border border-blue-300 text-blue-800 text-xs font-semibold"><Download size={14}/> Plantilla CSV</button></div>
        </div>
        <label className="block border-2 border-dashed border-slate-300 rounded-lg p-5 text-center cursor-pointer hover:border-blue-500">
          <FileSpreadsheet className="mx-auto w-8 h-8 text-slate-500"/><span className="block text-sm font-semibold mt-2">Seleccionar archivo .xlsx o .csv</span><span className="block text-xs text-slate-500 mt-1">{fileName || 'Excel o CSV para importar'}</span><input type="file" accept=".xlsx,.csv" className="hidden" onChange={e=>{const f=e.target.files?.[0];if(f)void readFile(f);e.currentTarget.value='';}}/>
        </label>
        {busy && <p className="text-sm text-slate-600">Leyendo archivo y validando datos…</p>}
        {notice && <p className="text-sm text-emerald-700">{notice}</p>}
        {errors.length>0 && <div className="border border-amber-300 bg-amber-50 rounded p-3 text-xs text-amber-950"><strong>Filas omitidas / observaciones ({errors.length})</strong><ul className="mt-1 space-y-1 max-h-36 overflow-y-auto">{errors.map((e,i)=><li key={i}>{e}</li>)}</ul></div>}
        {rows.length>0 && <div className="space-y-2"><p className="text-sm font-semibold text-slate-800">Artículos válidos: {rows.length} (sin duplicados)</p><div className="overflow-auto max-h-64 border rounded"><table className="min-w-full text-xs"><thead className="sticky top-0 bg-slate-100"><tr>{HEADERS.map(h=><th key={h} className="text-left p-2 border-b whitespace-nowrap">{h}</th>)}</tr></thead><tbody>{rows.slice(0,100).map((r,i)=><tr key={i}>{[r.codigo,r.descripcion,r.categoria,r.stock,costCurrency==='USD'?'$ '+(r.costoUsdOriginal??0):'Bs '+r.costoUnit,r.precioVenta].map((v,j)=><td key={j} className="p-2 border-b whitespace-nowrap">{v}</td>)}</tr>)}</tbody></table></div>{rows.length>100&&<p className="text-xs text-slate-500">Se muestran los primeros 100 de {rows.length}.</p>}</div>}
      </div>
      <footer className="flex flex-wrap justify-end gap-2 p-4 border-t bg-slate-50"><button type="button" onClick={onClose} className="px-3 py-2 text-xs font-medium border rounded bg-white">Cancelar</button><button type="button" disabled={!rows.length||busy} onClick={()=>onImport(rows)} title={costCurrency==='USD'?'Importa los artículos bloqueados hasta convertir cada costo a Bs.':'Importa los artículos con costos ya expresados en bolívares.'} className="px-4 py-2 text-xs font-semibold rounded bg-[#12304a] text-white disabled:opacity-40"><Upload size={14} className="inline mr-1"/>Importar {rows.length} artículos</button></footer>
    </div>
  </div>;
};

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
