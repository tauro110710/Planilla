import React from 'react';
import { Calculator, Trash2, CalendarDays } from 'lucide-react';
import { PlanillaHeader, PlanillaRow } from '../types/planilla';
import {
  computePlanillaTotals,
  formatNumberVE,
  formatUnitsVE,
  getTripleMismatch,
  rowHasData,
} from '../utils/calculations';
import { NumericCell } from './NumericCell';

function toDateInputValue(value: string) {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
}
function fromDateInputValue(value: string) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

interface OfficialPlanillaGridProps {
  header: PlanillaHeader;
  rows: PlanillaRow[];
  visibleRowIds: Set<string> | null;
  includeTotalsRow: boolean;
  onHeaderChange: (patch: Partial<PlanillaHeader>) => void;
  onRowFieldChange: (
    rowId: string,
    section:
      | 'existenciaInicial'
      | 'entradas'
      | 'salidas'
      | 'autoconsumo'
      | 'inventarioFinal',
    field: 'unid' | 'costoUnit' | 'costoTotal',
    value: number | null
  ) => void;
  onRetirosChange: (rowId: string, field: 'unid' | 'total', value: number | null) => void;
  onTextChange: (rowId: string, field: 'codigo' | 'descripcion', value: string) => void;
  onRecalculateRow: (rowId: string) => void;
  onDeleteRow: (rowId: string) => void;
}

export const OfficialPlanillaGrid: React.FC<OfficialPlanillaGridProps> = ({
  header,
  rows,
  visibleRowIds,
  includeTotalsRow,
  onHeaderChange,
  onRowFieldChange,
  onRetirosChange,
  onTextChange,
  onRecalculateRow,
  onDeleteRow,
}) => {
  const displayedRows = visibleRowIds
    ? rows.filter((r) => visibleRowIds.has(r.id))
    : rows;

  const activeRows = rows.filter(rowHasData);
  const totals = computePlanillaTotals(activeRows);

  return (
    <div className="w-full max-w-full bg-white border border-slate-300 shadow-xs overflow-x-auto">
      <div className="inline-block min-w-full p-4 sm:p-7 text-slate-950">
        {/* Official SENIAT Art. 177 Header — strict non-altered layout */}
        <div className="grid grid-cols-12 items-start gap-2 mb-3">
          <div className="col-span-4 space-y-1.5">
            <div className="flex items-baseline gap-1.5">
              <label
                htmlFor="seniat-empresa"
                className="text-[11px] font-bold tracking-tight text-slate-950 whitespace-nowrap"
              >
                EMPRESA:
              </label>
              <input
                id="seniat-empresa"
                type="text"
                value={header.empresa}
                onChange={(e) => onHeaderChange({ empresa: e.target.value })}
                placeholder="Razón social de la empresa"
                className="w-full border-b border-slate-900 bg-transparent px-1 py-0.5 text-xs font-medium text-slate-950 placeholder:text-slate-400 focus:outline-none focus:bg-sky-50"
              />
            </div>
            <div className="flex items-baseline gap-1.5">
              <label
                htmlFor="seniat-rif"
                className="text-[11px] font-bold tracking-tight text-slate-950 whitespace-nowrap"
              >
                RIF:
              </label>
              <input
                id="seniat-rif"
                type="text"
                value={header.rif}
                onChange={(e) => onHeaderChange({ rif: e.target.value })}
                placeholder="J-00000000-0"
                className="w-48 border-b border-slate-900 bg-transparent px-1 py-0.5 font-mono text-xs font-medium text-slate-950 placeholder:text-slate-400 focus:outline-none focus:bg-sky-50"
              />
            </div>
          </div>

          <div className="col-span-6 text-center pt-0.5">
            <h2 className="text-[15px] font-bold tracking-tight text-slate-950 leading-snug">
              CONTROL DE ENTRADAS Y SALIDAS DE INVENTARIOS.
            </h2>
            <p className="text-[12px] font-bold text-slate-950 mt-0.5">
              177 REGLAMENTO DE LA LEY DE ISLR
            </p>
          </div>

          <div className="col-span-2 text-right pt-5">
            <span className="text-[11px] font-bold tracking-tight text-slate-950">
              ARTÍCULO
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-baseline gap-6 mb-3">
          <span className="text-[11px] font-bold text-slate-950">PERIODO:</span>
          <div className="flex items-baseline gap-1.5">
            <label
              htmlFor="seniat-desde"
              className="text-[11px] font-bold text-slate-950 whitespace-nowrap"
            >
              DESDE:
            </label>
            <div className="relative inline-flex items-center">
              <input
                id="seniat-desde"
                type="date"
                value={toDateInputValue(header.periodoDesde)}
                onChange={(e) => onHeaderChange({ periodoDesde: fromDateInputValue(e.target.value) })}
                aria-label="Seleccionar fecha desde"
                className="w-36 border-b border-slate-900 bg-transparent px-1 py-0.5 font-mono text-xs text-slate-950 focus:outline-none focus:bg-sky-50"
              />
              <CalendarDays className="pointer-events-none absolute right-1 h-3.5 w-3.5 text-slate-600" />
            </div>
          </div>
          <div className="flex items-baseline gap-1.5">
            <label
              htmlFor="seniat-hasta"
              className="text-[11px] font-bold text-slate-950 whitespace-nowrap"
            >
              HASTA:
            </label>
            <div className="relative inline-flex items-center">
              <input
                id="seniat-hasta"
                type="date"
                value={toDateInputValue(header.periodoHasta)}
                onChange={(e) => onHeaderChange({ periodoHasta: fromDateInputValue(e.target.value) })}
                aria-label="Seleccionar fecha hasta"
                className="w-36 border-b border-slate-900 bg-transparent px-1 py-0.5 font-mono text-xs text-slate-950 focus:outline-none focus:bg-sky-50"
              />
              <CalendarDays className="pointer-events-none absolute right-1 h-3.5 w-3.5 text-slate-600" />
            </div>
          </div>
        </div>

        {/* Exact 19-Column SENIAT Official Table — auto-layout so columns expand cleanly to fit any amount */}
        <table className="w-max min-w-full border-collapse border border-slate-950">
          <thead>
            <tr className="bg-slate-100 text-[9.5px] font-bold text-slate-950 text-center">
              <th
                rowSpan={2}
                className="border border-slate-950 px-2 py-1.5 align-middle min-w-[78px] whitespace-nowrap"
              >
                CODIGO
              </th>
              <th
                rowSpan={2}
                className="border border-slate-950 px-2 py-1.5 align-middle min-w-[190px] whitespace-nowrap"
              >
                DESCRIPCION
              </th>
              <th colSpan={3} className="border border-slate-950 px-2 py-1 whitespace-nowrap">
                EXISTENCIA INICIAL
              </th>
              <th colSpan={3} className="border border-slate-950 px-2 py-1 whitespace-nowrap">
                ENTRADAS (Compras)
              </th>
              <th colSpan={3} className="border border-slate-950 px-2 py-1 whitespace-nowrap">
                SALIDAS (Ventas)
              </th>
              <th colSpan={3} className="border border-slate-950 px-2 py-1 whitespace-nowrap">
                AUTOCONSUMO
              </th>
              <th colSpan={2} className="border border-slate-950 px-2 py-1 whitespace-nowrap">
                RETIROS
              </th>
              <th colSpan={3} className="border border-slate-950 px-2 py-1 whitespace-nowrap">
                INVENTARIO FINAL
              </th>
              <th
                rowSpan={2}
                className="border-y border-r border-slate-300 bg-slate-50 text-[9px] font-medium text-slate-500 px-2 py-1 min-w-[54px] whitespace-nowrap"
                title="Acciones de edición (no se exporta)"
              >
                Edición
              </th>
            </tr>
            <tr className="bg-slate-100 text-[8.5px] font-bold text-slate-950 text-center leading-tight">
              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">UNID.</th>
              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">COSTO UNIT.</th>
              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">COSTO TOTAL</th>

              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">UNID.</th>
              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">COSTO UNIT.</th>
              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">COSTO TOTAL</th>

              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">UNID.</th>
              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">COSTO UNIT.</th>
              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">COSTO TOTAL</th>

              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">UNID.</th>
              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">COSTO UNIT.</th>
              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">COSTO TOTAL</th>

              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">UNID.</th>
              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">TOTAL</th>

              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">UNID.</th>
              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">COSTO UNIT.</th>
              <th className="border border-slate-950 px-1.5 py-1 whitespace-nowrap">COSTO TOTAL</th>
            </tr>
          </thead>

          <tbody>
            {displayedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={20}
                  className="border border-slate-950 py-8 text-center text-xs text-slate-500"
                >
                  No hay artículos que coincidan con el filtro aplicado.
                </td>
              </tr>
            ) : (
              displayedRows.map((row, idx) => {
                const eiMismatch = getTripleMismatch(row.existenciaInicial);
                const entMismatch = getTripleMismatch(row.entradas);
                const salMismatch = getTripleMismatch(row.salidas);
                const autMismatch = getTripleMismatch(row.autoconsumo);
                const invMismatch = getTripleMismatch(row.inventarioFinal);
                const negativeStock = typeof row.inventarioFinal.unid === 'number' && row.inventarioFinal.unid < 0;

                return (
                  <tr key={row.id} className="h-[28px] hover:bg-slate-50/80 transition-colors">
                    <td className="border border-slate-950 p-0">
                      <div className="inline-grid items-center w-full min-w-[78px]">
                        <span
                          aria-hidden="true"
                          className="invisible col-start-1 row-start-1 px-1.5 py-1 font-mono text-[11px] whitespace-pre pointer-events-none select-none"
                        >
                          {row.codigo || 'ART-000'}
                        </span>
                        <input
                          type="text"
                          aria-label={`Código fila ${idx + 1}`}
                          value={row.codigo}
                          onChange={(e) => onTextChange(row.id, 'codigo', e.target.value)}
                          className="col-start-1 row-start-1 w-full h-full min-w-0 px-1.5 py-1 font-mono text-[11px] text-slate-950 bg-transparent outline-none focus:bg-sky-50"
                        />
                      </div>
                    </td>
                    <td className="border border-slate-950 p-0">
                      <div className="inline-grid items-center w-full min-w-[190px]">
                        <span
                          aria-hidden="true"
                          className="invisible col-start-1 row-start-1 px-1.5 py-1 text-[11px] whitespace-pre pointer-events-none select-none"
                        >
                          {row.descripcion || 'Descripción del producto'}
                        </span>
                        <input
                          type="text"
                          aria-label={`Descripción fila ${idx + 1}`}
                          value={row.descripcion}
                          onChange={(e) => onTextChange(row.id, 'descripcion', e.target.value)}
                          className="col-start-1 row-start-1 w-full h-full min-w-0 px-1.5 py-1 text-[11px] text-slate-950 bg-transparent outline-none focus:bg-sky-50"
                        />
                      </div>
                    </td>

                    {/* EXISTENCIA INICIAL */}
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Existencia Inicial Unidades fila ${idx + 1}`}
                        value={row.existenciaInicial.unid}
                        isUnit
                        onChange={(v) =>
                          onRowFieldChange(row.id, 'existenciaInicial', 'unid', v)
                        }
                      />
                    </td>
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Existencia Inicial Costo Unitario fila ${idx + 1}`}
                        value={row.existenciaInicial.costoUnit}
                        onChange={(v) =>
                          onRowFieldChange(row.id, 'existenciaInicial', 'costoUnit', v)
                        }
                      />
                    </td>
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Existencia Inicial Costo Total fila ${idx + 1}`}
                        value={row.existenciaInicial.costoTotal}
                        hasMismatch={eiMismatch}
                        mismatchTitle="El costo total difiere de Unidades × Costo Unitario"
                        onChange={(v) =>
                          onRowFieldChange(row.id, 'existenciaInicial', 'costoTotal', v)
                        }
                      />
                    </td>

                    {/* ENTRADAS (Compras) */}
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Entradas Unidades fila ${idx + 1}`}
                        value={row.entradas.unid}
                        isUnit
                        onChange={(v) => onRowFieldChange(row.id, 'entradas', 'unid', v)}
                      />
                    </td>
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Entradas Costo Unitario fila ${idx + 1}`}
                        value={row.entradas.costoUnit}
                        onChange={(v) => onRowFieldChange(row.id, 'entradas', 'costoUnit', v)}
                      />
                    </td>
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Entradas Costo Total fila ${idx + 1}`}
                        value={row.entradas.costoTotal}
                        hasMismatch={entMismatch}
                        mismatchTitle="El costo total difiere de Unidades × Costo Unitario"
                        onChange={(v) => onRowFieldChange(row.id, 'entradas', 'costoTotal', v)}
                      />
                    </td>

                    {/* SALIDAS (Ventas) */}
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Salidas Unidades fila ${idx + 1}`}
                        value={row.salidas.unid}
                        isUnit
                        onChange={(v) => onRowFieldChange(row.id, 'salidas', 'unid', v)}
                      />
                    </td>
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Salidas Costo Unitario fila ${idx + 1}`}
                        value={row.salidas.costoUnit}
                        onChange={(v) => onRowFieldChange(row.id, 'salidas', 'costoUnit', v)}
                      />
                    </td>
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Salidas Costo Total fila ${idx + 1}`}
                        value={row.salidas.costoTotal}
                        hasMismatch={salMismatch}
                        mismatchTitle="El costo total difiere de Unidades × Costo Unitario"
                        onChange={(v) => onRowFieldChange(row.id, 'salidas', 'costoTotal', v)}
                      />
                    </td>

                    {/* AUTOCONSUMO */}
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Autoconsumo Unidades fila ${idx + 1}`}
                        value={row.autoconsumo.unid}
                        isUnit
                        onChange={(v) => onRowFieldChange(row.id, 'autoconsumo', 'unid', v)}
                      />
                    </td>
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Autoconsumo Costo Unitario fila ${idx + 1}`}
                        value={row.autoconsumo.costoUnit}
                        onChange={(v) =>
                          onRowFieldChange(row.id, 'autoconsumo', 'costoUnit', v)
                        }
                      />
                    </td>
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Autoconsumo Costo Total fila ${idx + 1}`}
                        value={row.autoconsumo.costoTotal}
                        hasMismatch={autMismatch}
                        mismatchTitle="El costo total difiere de Unidades × Costo Unitario"
                        onChange={(v) =>
                          onRowFieldChange(row.id, 'autoconsumo', 'costoTotal', v)
                        }
                      />
                    </td>

                    {/* RETIROS */}
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Retiros Unidades fila ${idx + 1}`}
                        value={row.retiros.unid}
                        isUnit
                        onChange={(v) => onRetirosChange(row.id, 'unid', v)}
                      />
                    </td>
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Retiros Total fila ${idx + 1}`}
                        value={row.retiros.total}
                        onChange={(v) => onRetirosChange(row.id, 'total', v)}
                      />
                    </td>

                    {/* INVENTARIO FINAL */}
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Inventario Final Unidades fila ${idx + 1}`}
                        value={row.inventarioFinal.unid}
                        isUnit
                        hasMismatch={negativeStock}
                        mismatchTitle="Stock negativo: las salidas superan las existencias disponibles. Revise y corrija los movimientos."
                        onChange={(v) =>
                          onRowFieldChange(row.id, 'inventarioFinal', 'unid', v)
                        }
                      />
                    </td>
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Inventario Final Costo Unitario fila ${idx + 1}`}
                        value={row.inventarioFinal.costoUnit}
                        onChange={(v) =>
                          onRowFieldChange(row.id, 'inventarioFinal', 'costoUnit', v)
                        }
                      />
                    </td>
                    <td className="border border-slate-950 p-0">
                      <NumericCell
                        ariaLabel={`Inventario Final Costo Total fila ${idx + 1}`}
                        value={row.inventarioFinal.costoTotal}
                        hasMismatch={invMismatch}
                        mismatchTitle="El costo total difiere de Unidades × Costo Unitario"
                        onChange={(v) =>
                          onRowFieldChange(row.id, 'inventarioFinal', 'costoTotal', v)
                        }
                      />
                    </td>

                    {/* Row editor actions */}
                    <td className="border-b border-r border-slate-200 bg-slate-50 px-1 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => onRecalculateRow(row.id)}
                          title="Recalcular fila"
                          aria-label={`Recalcular fila ${idx + 1}`}
                          className="p-1 text-slate-500 hover:text-slate-900 rounded-xs focus-visible:outline-2 focus-visible:outline-slate-900"
                        >
                          <Calculator className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRow(row.id)}
                          title="Eliminar fila"
                          aria-label={`Eliminar fila ${idx + 1}`}
                          className="p-1 text-slate-400 hover:text-red-700 rounded-xs focus-visible:outline-2 focus-visible:outline-red-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}

            {includeTotalsRow && (
              <tr className="bg-slate-100 font-bold text-[11px] text-slate-950 h-[30px]">
                <td colSpan={2} className="border border-slate-950 px-2 text-right whitespace-nowrap">
                  TOTALES
                </td>
                <td className="border border-slate-950 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatUnitsVE(totals.existenciaInicial.unid)}
                </td>
                <td className="border border-slate-950" />
                <td className="border border-slate-950 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatNumberVE(totals.existenciaInicial.costoTotal)}
                </td>

                <td className="border border-slate-950 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatUnitsVE(totals.entradas.unid)}
                </td>
                <td className="border border-slate-950" />
                <td className="border border-slate-950 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatNumberVE(totals.entradas.costoTotal)}
                </td>

                <td className="border border-slate-950 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatUnitsVE(totals.salidas.unid)}
                </td>
                <td className="border border-slate-950" />
                <td className="border border-slate-950 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatNumberVE(totals.salidas.costoTotal)}
                </td>

                <td className="border border-slate-950 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatUnitsVE(totals.autoconsumo.unid)}
                </td>
                <td className="border border-slate-950" />
                <td className="border border-slate-950 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatNumberVE(totals.autoconsumo.costoTotal)}
                </td>

                <td className="border border-slate-950 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatUnitsVE(totals.retiros.unid)}
                </td>
                <td className="border border-slate-950 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatNumberVE(totals.retiros.total)}
                </td>

                <td className="border border-slate-950 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatUnitsVE(totals.inventarioFinal.unid)}
                </td>
                <td className="border border-slate-950" />
                <td className="border border-slate-950 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatNumberVE(totals.inventarioFinal.costoTotal)}
                </td>
                <td className="border-b border-r border-slate-200 bg-slate-50" />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
