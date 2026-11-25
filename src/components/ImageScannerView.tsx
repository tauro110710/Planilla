import React, { useRef, useState } from 'react';
import { RotateCw, Upload, FileImage, AlertCircle, Loader2, CheckCircle2 } from 'lucide-react';
import { PlanillaHeader, PlanillaRow } from '../types/planilla';

interface ExtractedPayload {
  empresa: string;
  rif: string;
  periodoDesde: string;
  periodoHasta: string;
  rows: Array<Omit<PlanillaRow, 'id'>>;
}

interface ImageScannerViewProps {
  onApplyExtracted: (
    header: PlanillaHeader,
    rows: PlanillaRow[],
    mode: 'replace' | 'append'
  ) => void;
  onCancel: () => void;
}

export const ImageScannerView: React.FC<ImageScannerViewProps> = ({
  onApplyExtracted,
  onCancel,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('image/jpeg');
  const [isSample, setIsSample] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [isExtracting, setIsExtracting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [extractedSummary, setExtractedSummary] = useState<string | null>(null);

  const handleFileSelect = (file: File) => {
    setErrorMessage(null);
    setExtractedSummary(null);
    if (!file.type.startsWith('image/')) {
      setErrorMessage('Por favor seleccione un archivo de imagen válido (JPG, PNG o WEBP).');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setPreviewUrl(result);
      setImageBase64(result);
      setMimeType(file.type || 'image/jpeg');
      setIsSample(false);
      setRotation(0);
    };
    reader.onerror = () => {
      setErrorMessage('No se pudo leer el archivo seleccionado.');
    };
    reader.readAsDataURL(file);
  };

  const handleLoadAttachedSample = () => {
    setErrorMessage(null);
    setExtractedSummary(null);
    setPreviewUrl('/assets/aistudio/IMG-20261123-WA0016_2a4f5433.jpg');
    setImageBase64(null);
    setMimeType('image/jpeg');
    setIsSample(true);
    setRotation(-90);
  };

  const handleExtract = async () => {
    if (!isSample && !imageBase64) {
      setErrorMessage('Adjunte una imagen de la planilla antes de iniciar la lectura.');
      return;
    }

    setIsExtracting(true);
    setErrorMessage(null);
    setExtractedSummary(null);

    try {
      const response = await fetch('/api/extract-planilla', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isSample
            ? { useSampleImage: true }
            : { imageBase64, mimeType }
        ),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'No se pudo procesar la imagen de la planilla.');
      }

      const payload = data as ExtractedPayload;
      const mappedRows: PlanillaRow[] = (payload.rows || []).map((row, index) => ({
        id:
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `ocr-${Date.now()}-${index}`,
        codigo: row.codigo ?? '',
        descripcion: row.descripcion ?? '',
        existenciaInicial: {
          unid: row.existenciaInicial?.unid ?? null,
          costoUnit: row.existenciaInicial?.costoUnit ?? null,
          costoTotal: row.existenciaInicial?.costoTotal ?? null,
        },
        entradas: {
          unid: row.entradas?.unid ?? null,
          costoUnit: row.entradas?.costoUnit ?? null,
          costoTotal: row.entradas?.costoTotal ?? null,
        },
        salidas: {
          unid: row.salidas?.unid ?? null,
          costoUnit: row.salidas?.costoUnit ?? null,
          costoTotal: row.salidas?.costoTotal ?? null,
        },
        autoconsumo: {
          unid: row.autoconsumo?.unid ?? null,
          costoUnit: row.autoconsumo?.costoUnit ?? null,
          costoTotal: row.autoconsumo?.costoTotal ?? null,
        },
        retiros: {
          unid: row.retiros?.unid ?? null,
          total: row.retiros?.total ?? null,
        },
        inventarioFinal: {
          unid: row.inventarioFinal?.unid ?? null,
          costoUnit: row.inventarioFinal?.costoUnit ?? null,
          costoTotal: row.inventarioFinal?.costoTotal ?? null,
        },
      }));

      setExtractedSummary(
        `Se detectaron ${mappedRows.length} filas para ${payload.empresa || 'la planilla'}.`
      );

      onApplyExtracted(
        {
          empresa: payload.empresa || '',
          rif: payload.rif || '',
          periodoDesde: payload.periodoDesde || '',
          periodoHasta: payload.periodoHasta || '',
        },
        mappedRows,
        importMode
      );
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Ocurrió un error inesperado al analizar la imagen.'
      );
    } finally {
      setIsExtracting(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Digitalización Automática desde Imagen
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Suba una fotografía o escaneo de la planilla física (Art. 177 ISLR) para extraer
            encabezado y filas automáticamente manteniendo intacto el diseño oficial.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          Volver a la Planilla
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Controls & Upload */}
        <div className="lg:col-span-5 min-w-0 w-full space-y-5">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) handleFileSelect(dropped);
            }}
            className="border border-dashed border-slate-300 bg-slate-50 p-6 text-center space-y-3"
          >
            <Upload className="w-7 h-7 text-slate-500 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-slate-900">
                Arrastre la foto de su planilla aquí
              </p>
              <p className="text-xs text-slate-500">
                Soporta formatos JPG, PNG o WEBP, incluso si la fotografía está rotada.
              </p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileSelect(file);
              }}
            />
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                Seleccionar Archivo
              </button>
              <button
                type="button"
                onClick={handleLoadAttachedSample}
                className="px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap"
              >
                Usar Planilla de Muestra
              </button>
            </div>
          </div>

          <div className="space-y-2 border border-slate-200 p-4">
            <p className="text-xs font-semibold text-slate-900">Modo de importación</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setImportMode('replace')}
                className={`px-3 py-2 text-xs font-medium rounded-md border text-left transition-colors ${
                  importMode === 'replace'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Reemplazar planilla actual
              </button>
              <button
                type="button"
                onClick={() => setImportMode('append')}
                className={`px-3 py-2 text-xs font-medium rounded-md border text-left transition-colors ${
                  importMode === 'append'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Agregar filas al final
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Use &ldquo;Agregar filas al final&rdquo; si está digitalizando un inventario de varias hojas.
            </p>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 border border-red-200 bg-red-50 text-red-800 text-xs"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {extractedSummary && (
            <div className="flex items-start gap-2.5 p-3 border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{extractedSummary}</span>
            </div>
          )}

          <button
            type="button"
            disabled={isExtracting || (!previewUrl && !isSample)}
            onClick={handleExtract}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            {isExtracting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Leyendo datos de la planilla...</span>
              </>
            ) : (
              <span>Extraer Información Automáticamente</span>
            )}
          </button>
        </div>

        {/* Right: Image Preview */}
        <div className="lg:col-span-7 min-w-0 w-full border border-slate-200 bg-slate-50 p-4 min-h-[320px] sm:min-h-[420px] flex flex-col">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 mb-3">
            <span className="text-xs font-medium text-slate-700">
              Vista previa del documento
            </span>
            {previewUrl && (
              <button
                type="button"
                onClick={() => setRotation((prev) => (prev + 90) % 360)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Rotar 90°</span>
              </button>
            )}
          </div>

          {previewUrl ? (
            <div className="flex-1 flex items-center justify-center overflow-hidden bg-slate-900/5 p-2 max-h-[540px]">
              <img
                src={previewUrl}
                alt="Vista previa de la planilla SENIAT Art. 177"
                referrerPolicy="no-referrer"
                style={{ transform: `rotate(${rotation}deg)` }}
                className="max-h-[480px] max-w-full object-contain transition-transform duration-150"
              />
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-slate-500 space-y-2">
              <FileImage className="w-10 h-10 text-slate-300" />
              <p className="text-sm font-medium text-slate-700">
                Ninguna imagen cargada todavía
              </p>
              <p className="text-xs text-slate-500 max-w-sm">
                Seleccione una foto de su computadora o haga clic en &ldquo;Usar Planilla de Muestra&rdquo;
                para probar con la imagen adjunta.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
