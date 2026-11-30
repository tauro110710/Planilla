import ExcelJS from 'exceljs';
import { ExportOptions, PlanillaDocument } from '../types/planilla';
import { computePlanillaTotals, formatNumberVE, formatUnitsVE, rowHasData } from './calculations';

const THIN_BLACK: ExcelJS.Border = { style: 'thin', color: { argb: 'FF000000' } };
const MEDIUM_BLACK: ExcelJS.Border = { style: 'medium', color: { argb: 'FF000000' } };

const CELL_BORDER: Partial<ExcelJS.Borders> = {
  top: THIN_BLACK,
  left: THIN_BLACK,
  bottom: THIN_BLACK,
  right: THIN_BLACK,
};

export async function exportPlanillaToExcel(
  doc: PlanillaDocument,
  options: ExportOptions
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = doc.header.empresa || 'Planilla 177 SENIAT';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Control Art. 177 ISLR', {
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: {
        left: 0.25,
        right: 0.25,
        top: 0.35,
        bottom: 0.35,
        header: 0.15,
        footer: 0.15,
      },
    },
    views: [{ showGridLines: true }],
  });

  // Base minimum widths per column
  const minWidths = [
    9, // A: CODIGO
    24, // B: DESCRIPCION
    8, 12, 13.5, // C, D, E: EXISTENCIA INICIAL
    8, 12, 13.5, // F, G, H: ENTRADAS (Compras)
    8, 12, 13.5, // I, J, K: SALIDAS (Ventas)
    8, 12, 13.5, // L, M, N: AUTOCONSUMO
    8, 13.5, // O, P: RETIROS
    8, 12, 13.5, // Q, R, S: INVENTARIO FINAL
  ];
  const dynamicWidths = [...minWidths];

  const registerWidth = (colIndexZeroBased: number, formattedText: string) => {
    if (!formattedText) return;
    dynamicWidths[colIndexZeroBased] = Math.max(
      dynamicWidths[colIndexZeroBased],
      formattedText.length + 3.5
    );
  };

  // Row 1: EMPRESA + Main Title + ARTÍCULO
  sheet.mergeCells('A1:B1');
  sheet.getCell('A1').value = `EMPRESA: ${doc.header.empresa || ''}`;
  sheet.getCell('A1').font = { name: 'Arial', size: 9, bold: true };
  sheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'left' };

  sheet.mergeCells('C1:P1');
  sheet.getCell('C1').value = 'CONTROL DE ENTRADAS Y SALIDAS DE INVENTARIOS.';
  sheet.getCell('C1').font = { name: 'Arial', size: 12, bold: true };
  sheet.getCell('C1').alignment = { vertical: 'middle', horizontal: 'center' };

  sheet.mergeCells('Q1:S1');
  sheet.getCell('Q1').value = 'ARTÍCULO';
  sheet.getCell('Q1').font = { name: 'Arial', size: 9, bold: true };
  sheet.getCell('Q1').alignment = { vertical: 'middle', horizontal: 'right' };
  sheet.getRow(1).height = 20;

  // Row 2: RIF + 177 REGLAMENTO DE LA LEY DE ISLR
  sheet.mergeCells('A2:B2');
  sheet.getCell('A2').value = `RIF: ${doc.header.rif || ''}`;
  sheet.getCell('A2').font = { name: 'Arial', size: 9, bold: true };
  sheet.getCell('A2').alignment = { vertical: 'middle', horizontal: 'left' };

  sheet.mergeCells('C2:P2');
  sheet.getCell('C2').value = '177 REGLAMENTO DE LA LEY DE ISLR';
  sheet.getCell('C2').font = { name: 'Arial', size: 10, bold: true };
  sheet.getCell('C2').alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.getRow(2).height = 18;

  // Row 3: PERIODO
  sheet.mergeCells('A3:S3');
  const desde = doc.header.periodoDesde || '____________________';
  const hasta = doc.header.periodoHasta || '____________________';
  sheet.getCell('A3').value = `PERIODO:   DESDE: ${desde}        HASTA: ${hasta}`;
  sheet.getCell('A3').font = { name: 'Arial', size: 9, bold: true };
  sheet.getCell('A3').alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getRow(3).height = 18;

  // Row 4: Spacer
  sheet.getRow(4).height = 6;

  // Rows 5-6: Official SENIAT Double-Row Header
  sheet.mergeCells('A5:A6');
  sheet.getCell('A5').value = 'CÓDIGO';

  sheet.mergeCells('B5:B6');
  sheet.getCell('B5').value = 'DESCRIPCIÓN';

  sheet.mergeCells('C5:E5');
  sheet.getCell('C5').value = 'EXISTENCIA INICIAL';
  sheet.getCell('C6').value = 'UNID.';
  sheet.getCell('D6').value = 'COSTO UNIT.';
  sheet.getCell('E6').value = 'COSTO TOTAL';

  sheet.mergeCells('F5:H5');
  sheet.getCell('F5').value = 'ENTRADAS (Compras)';
  sheet.getCell('F6').value = 'UNID.';
  sheet.getCell('G6').value = 'COSTO UNIT.';
  sheet.getCell('H6').value = 'COSTO TOTAL';

  sheet.mergeCells('I5:K5');
  sheet.getCell('I5').value = 'SALIDAS (Ventas)';
  sheet.getCell('I6').value = 'UNID.';
  sheet.getCell('J6').value = 'COSTO UNIT.';
  sheet.getCell('K6').value = 'COSTO TOTAL';

  sheet.mergeCells('L5:N5');
  sheet.getCell('L5').value = 'AUTOCONSUMO';
  sheet.getCell('L6').value = 'UNID.';
  sheet.getCell('M6').value = 'COSTO UNIT.';
  sheet.getCell('N6').value = 'COSTO TOTAL';

  sheet.mergeCells('O5:P5');
  sheet.getCell('O5').value = 'RETIROS';
  sheet.getCell('O6').value = 'UNID.';
  sheet.getCell('P6').value = 'TOTAL';

  sheet.mergeCells('Q5:S5');
  sheet.getCell('Q5').value = 'INVENTARIO FINAL';
  sheet.getCell('Q6').value = 'UNID.';
  sheet.getCell('R6').value = 'COSTO UNIT.';
  sheet.getCell('S6').value = 'COSTO TOTAL';

  sheet.getRow(5).height = 18;
  sheet.getRow(6).height = 22;

  for (let r = 5; r <= 6; r++) {
    for (let c = 1; c <= 19; c++) {
      const cell = sheet.getCell(r, c);
      cell.font = { name: 'Arial', size: r === 5 ? 8 : 7, bold: true };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF3F4F6' },
      };
      cell.border = {
        top: r === 5 ? MEDIUM_BLACK : THIN_BLACK,
        bottom: r === 6 ? MEDIUM_BLACK : THIN_BLACK,
        left: THIN_BLACK,
        right: THIN_BLACK,
      };
    }
  }

  const activeRows = doc.rows.filter(rowHasData);
  const targetRowCount = options.padBlankRows
    ? Math.max(activeRows.length, options.minRowsPerSheet)
    : Math.max(activeRows.length, 1);

  const unitCols = new Set([3, 6, 9, 12, 15, 17]);
  const moneyCols = new Set([4, 5, 7, 8, 10, 11, 13, 14, 16, 18, 19]);

  const startDataRow = 7;
  for (let idx = 0; idx < targetRowCount; idx++) {
    const excelRowIdx = startDataRow + idx;
    const rowData = activeRows[idx];
    const excelRow = sheet.getRow(excelRowIdx);
    excelRow.height = 17;

    if (rowData) {
      sheet.getCell(excelRowIdx, 1).value = rowData.codigo || null;
      sheet.getCell(excelRowIdx, 2).value = rowData.descripcion || null;
      registerWidth(0, rowData.codigo);
      registerWidth(1, rowData.descripcion);

      // Existencia Inicial (C, D, E)
      sheet.getCell(excelRowIdx, 3).value = rowData.existenciaInicial.unid;
      sheet.getCell(excelRowIdx, 4).value = rowData.existenciaInicial.costoUnit;
      sheet.getCell(excelRowIdx, 5).value =
        rowData.existenciaInicial.unid !== null && rowData.existenciaInicial.costoUnit !== null
          ? { formula: `C${excelRowIdx}*D${excelRowIdx}`, result: rowData.existenciaInicial.costoTotal ?? undefined }
          : rowData.existenciaInicial.costoTotal;
      registerWidth(2, formatUnitsVE(rowData.existenciaInicial.unid));
      registerWidth(3, formatNumberVE(rowData.existenciaInicial.costoUnit));
      registerWidth(4, formatNumberVE(rowData.existenciaInicial.costoTotal));

      // Entradas (F, G, H)
      sheet.getCell(excelRowIdx, 6).value = rowData.entradas.unid;
      sheet.getCell(excelRowIdx, 7).value = rowData.entradas.costoUnit;
      sheet.getCell(excelRowIdx, 8).value =
        rowData.entradas.unid !== null && rowData.entradas.costoUnit !== null
          ? { formula: `F${excelRowIdx}*G${excelRowIdx}`, result: rowData.entradas.costoTotal ?? undefined }
          : rowData.entradas.costoTotal;
      registerWidth(5, formatUnitsVE(rowData.entradas.unid));
      registerWidth(6, formatNumberVE(rowData.entradas.costoUnit));
      registerWidth(7, formatNumberVE(rowData.entradas.costoTotal));

      // Salidas (I, J, K)
      sheet.getCell(excelRowIdx, 9).value = rowData.salidas.unid;
      sheet.getCell(excelRowIdx, 10).value = rowData.salidas.costoUnit;
      sheet.getCell(excelRowIdx, 11).value =
        rowData.salidas.unid !== null && rowData.salidas.costoUnit !== null
          ? { formula: `I${excelRowIdx}*J${excelRowIdx}`, result: rowData.salidas.costoTotal ?? undefined }
          : rowData.salidas.costoTotal;
      registerWidth(8, formatUnitsVE(rowData.salidas.unid));
      registerWidth(9, formatNumberVE(rowData.salidas.costoUnit));
      registerWidth(10, formatNumberVE(rowData.salidas.costoTotal));

      // Autoconsumo (L, M, N)
      sheet.getCell(excelRowIdx, 12).value = rowData.autoconsumo.unid;
      sheet.getCell(excelRowIdx, 13).value = rowData.autoconsumo.costoUnit;
      sheet.getCell(excelRowIdx, 14).value =
        rowData.autoconsumo.unid !== null && rowData.autoconsumo.costoUnit !== null
          ? { formula: `L${excelRowIdx}*M${excelRowIdx}`, result: rowData.autoconsumo.costoTotal ?? undefined }
          : rowData.autoconsumo.costoTotal;
      registerWidth(11, formatUnitsVE(rowData.autoconsumo.unid));
      registerWidth(12, formatNumberVE(rowData.autoconsumo.costoUnit));
      registerWidth(13, formatNumberVE(rowData.autoconsumo.costoTotal));

      // Retiros (O, P)
      sheet.getCell(excelRowIdx, 15).value = rowData.retiros.unid;
      sheet.getCell(excelRowIdx, 16).value = rowData.retiros.total;
      registerWidth(14, formatUnitsVE(rowData.retiros.unid));
      registerWidth(15, formatNumberVE(rowData.retiros.total));

      // Inventario Final (Q, R, S)
      sheet.getCell(excelRowIdx, 17).value = rowData.inventarioFinal.unid;
      sheet.getCell(excelRowIdx, 18).value = rowData.inventarioFinal.costoUnit;
      sheet.getCell(excelRowIdx, 19).value =
        rowData.inventarioFinal.unid !== null && rowData.inventarioFinal.costoUnit !== null
          ? { formula: `Q${excelRowIdx}*R${excelRowIdx}`, result: rowData.inventarioFinal.costoTotal ?? undefined }
          : rowData.inventarioFinal.costoTotal;
      registerWidth(16, formatUnitsVE(rowData.inventarioFinal.unid));
      registerWidth(17, formatNumberVE(rowData.inventarioFinal.costoUnit));
      registerWidth(18, formatNumberVE(rowData.inventarioFinal.costoTotal));
    }

    for (let c = 1; c <= 19; c++) {
      const cell = sheet.getCell(excelRowIdx, c);
      cell.font = { name: 'Arial', size: 8 };
      cell.border = CELL_BORDER;
      if (c <= 2) {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        if (unitCols.has(c)) {
          cell.numFmt = '#,##0.##';
        } else if (moneyCols.has(c)) {
          cell.numFmt = '#,##0.00';
        }
      }
    }
  }

  if (options.includeTotalsRow) {
    const totals = computePlanillaTotals(activeRows);
    registerWidth(2, formatUnitsVE(totals.existenciaInicial.unid));
    registerWidth(4, formatNumberVE(totals.existenciaInicial.costoTotal));
    registerWidth(5, formatUnitsVE(totals.entradas.unid));
    registerWidth(7, formatNumberVE(totals.entradas.costoTotal));
    registerWidth(8, formatUnitsVE(totals.salidas.unid));
    registerWidth(10, formatNumberVE(totals.salidas.costoTotal));
    registerWidth(11, formatUnitsVE(totals.autoconsumo.unid));
    registerWidth(13, formatNumberVE(totals.autoconsumo.costoTotal));
    registerWidth(14, formatUnitsVE(totals.retiros.unid));
    registerWidth(15, formatNumberVE(totals.retiros.total));
    registerWidth(16, formatUnitsVE(totals.inventarioFinal.unid));
    registerWidth(18, formatNumberVE(totals.inventarioFinal.costoTotal));

    const endDataRow = startDataRow + targetRowCount - 1;
    const totalRowIdx = endDataRow + 1;
    sheet.getRow(totalRowIdx).height = 19;

    sheet.mergeCells(`A${totalRowIdx}:B${totalRowIdx}`);
    sheet.getCell(`A${totalRowIdx}`).value = 'TOTALES';
    sheet.getCell(`A${totalRowIdx}`).alignment = { vertical: 'middle', horizontal: 'right' };

    const sumCols = [3, 5, 6, 8, 9, 11, 12, 14, 15, 16, 17, 19];
    for (let c = 1; c <= 19; c++) {
      const cell = sheet.getCell(totalRowIdx, c);
      cell.font = { name: 'Arial', size: 8, bold: true };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF3F4F6' },
      };
      cell.border = {
        top: MEDIUM_BLACK,
        bottom: MEDIUM_BLACK,
        left: THIN_BLACK,
        right: THIN_BLACK,
      };
      if (c > 2 && sumCols.includes(c)) {
        const colLetter = sheet.getColumn(c).letter;
        cell.value = { formula: `SUM(${colLetter}${startDataRow}:${colLetter}${endDataRow})` };
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = unitCols.has(c) ? '#,##0.##' : '#,##0.00';
      }
    }
  }

  // Apply dynamically computed widths so Excel never truncates with ###
  dynamicWidths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = Math.min(48, Math.ceil(width));
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = (doc.header.empresa || 'Planilla_177_SENIAT')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  link.href = url;
  link.download = `${safeName}_Art177_ISLR.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Give the browser's download manager time to consume the Blob URL.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
