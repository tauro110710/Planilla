import jsPDF from 'jspdf';
import autoTable, { RowInput } from 'jspdf-autotable';
import { ExportOptions, PlanillaDocument } from '../types/planilla';
import { computePlanillaTotals, formatNumberVE, formatUnitsVE, rowHasData } from './calculations';

export function exportPlanillaToPdf(doc: PlanillaDocument, options: ExportOptions): void {
  // Landscape Letter (279.4mm x 215.9mm)
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'letter',
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const marginX = 6;
  const usableWidth = pageWidth - marginX * 2; // 267.4mm

  const activeRows = doc.rows.filter(rowHasData);
  const targetRowCount = options.padBlankRows
    ? Math.max(activeRows.length, options.minRowsPerSheet)
    : Math.max(activeRows.length, 1);

  const rawStringRows: string[][] = [];
  const bodyRows: RowInput[] = [];

  for (let i = 0; i < targetRowCount; i++) {
    const r = activeRows[i];
    if (r) {
      const cells = [
        r.codigo || '',
        r.descripcion || '',
        formatUnitsVE(r.existenciaInicial.unid),
        formatNumberVE(r.existenciaInicial.costoUnit),
        formatNumberVE(r.existenciaInicial.costoTotal),
        formatUnitsVE(r.entradas.unid),
        formatNumberVE(r.entradas.costoUnit),
        formatNumberVE(r.entradas.costoTotal),
        formatUnitsVE(r.salidas.unid),
        formatNumberVE(r.salidas.costoUnit),
        formatNumberVE(r.salidas.costoTotal),
        formatUnitsVE(r.autoconsumo.unid),
        formatNumberVE(r.autoconsumo.costoUnit),
        formatNumberVE(r.autoconsumo.costoTotal),
        formatUnitsVE(r.retiros.unid),
        formatNumberVE(r.retiros.total),
        formatUnitsVE(r.inventarioFinal.unid),
        formatNumberVE(r.inventarioFinal.costoUnit),
        formatNumberVE(r.inventarioFinal.costoTotal),
      ];
      rawStringRows.push(cells);
      bodyRows.push(cells);
    } else {
      bodyRows.push(Array(19).fill(''));
    }
  }

  if (options.includeTotalsRow) {
    const totals = computePlanillaTotals(activeRows);
    const totalStrings = [
      '',
      'TOTALES',
      formatUnitsVE(totals.existenciaInicial.unid),
      '',
      formatNumberVE(totals.existenciaInicial.costoTotal),
      formatUnitsVE(totals.entradas.unid),
      '',
      formatNumberVE(totals.entradas.costoTotal),
      formatUnitsVE(totals.salidas.unid),
      '',
      formatNumberVE(totals.salidas.costoTotal),
      formatUnitsVE(totals.autoconsumo.unid),
      '',
      formatNumberVE(totals.autoconsumo.costoTotal),
      formatUnitsVE(totals.retiros.unid),
      formatNumberVE(totals.retiros.total),
      formatUnitsVE(totals.inventarioFinal.unid),
      '',
      formatNumberVE(totals.inventarioFinal.costoTotal),
    ];
    rawStringRows.push(totalStrings);

    bodyRows.push([
      { content: 'TOTALES', colSpan: 2, styles: { halign: 'right', fontStyle: 'bold', fillColor: [243, 244, 246] } },
      { content: totalStrings[2], styles: { fontStyle: 'bold', fillColor: [243, 244, 246] } },
      { content: '', styles: { fillColor: [243, 244, 246] } },
      { content: totalStrings[4], styles: { fontStyle: 'bold', fillColor: [243, 244, 246] } },
      { content: totalStrings[5], styles: { fontStyle: 'bold', fillColor: [243, 244, 246] } },
      { content: '', styles: { fillColor: [243, 244, 246] } },
      { content: totalStrings[7], styles: { fontStyle: 'bold', fillColor: [243, 244, 246] } },
      { content: totalStrings[8], styles: { fontStyle: 'bold', fillColor: [243, 244, 246] } },
      { content: '', styles: { fillColor: [243, 244, 246] } },
      { content: totalStrings[10], styles: { fontStyle: 'bold', fillColor: [243, 244, 246] } },
      { content: totalStrings[11], styles: { fontStyle: 'bold', fillColor: [243, 244, 246] } },
      { content: '', styles: { fillColor: [243, 244, 246] } },
      { content: totalStrings[13], styles: { fontStyle: 'bold', fillColor: [243, 244, 246] } },
      { content: totalStrings[14], styles: { fontStyle: 'bold', fillColor: [243, 244, 246] } },
      { content: totalStrings[15], styles: { fontStyle: 'bold', fillColor: [243, 244, 246] } },
      { content: totalStrings[16], styles: { fontStyle: 'bold', fillColor: [243, 244, 246] } },
      { content: '', styles: { fillColor: [243, 244, 246] } },
      { content: totalStrings[18], styles: { fontStyle: 'bold', fillColor: [243, 244, 246] } },
    ]);
  }

  const subHeaders = [
    'CODIGO',
    'DESCRIPCION',
    'UNID.', 'COSTO UNIT.', 'COSTO TOTAL',
    'UNID.', 'COSTO UNIT.', 'COSTO TOTAL',
    'UNID.', 'COSTO UNIT.', 'COSTO TOTAL',
    'UNID.', 'COSTO UNIT.', 'COSTO TOTAL',
    'UNID.', 'TOTAL',
    'UNID.', 'COSTO UNIT.', 'COSTO TOTAL',
  ];

  const unitCols = new Set([2, 5, 8, 11, 14, 16]);

  // Dynamically size all 19 columns and scale body font so NO numeric amount wraps or overlaps
  let chosenBodyFont = 6.4;
  let chosenHeadFont = 5.6;
  let computedWidths: number[] = [];

  for (let fs = 6.4; fs >= 4.2; fs -= 0.2) {
    const headFs = Math.max(4.0, fs - 0.8);
    const widths: number[] = [];

    for (let col = 0; col < 19; col++) {
      if (col === 0) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(fs);
        let maxCodeW = 10;
        for (const row of rawStringRows) {
          if (row[0]) {
            maxCodeW = Math.max(maxCodeW, pdf.getTextWidth(row[0]) + 2.0);
          }
        }
        widths.push(Math.min(18, Math.max(11, maxCodeW)));
      } else if (col === 1) {
        widths.push(28); // Minimum guaranteed width for DESCRIPCION (receives leftover width)
      } else {
        // Numeric column: measure max bold/normal string width + header width
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(fs);
        let maxTextW = 0;
        for (const row of rawStringRows) {
          const val = row[col];
          if (val) {
            maxTextW = Math.max(maxTextW, pdf.getTextWidth(val));
          }
        }
        pdf.setFontSize(headFs);
        const subHeaderParts = subHeaders[col].split(' ');
        let maxHeaderW = 0;
        for (const part of subHeaderParts) {
          maxHeaderW = Math.max(maxHeaderW, pdf.getTextWidth(part));
        }

        const minColW = unitCols.has(col) ? 7.8 : 11.2;
        const neededW = Math.max(minColW, maxTextW + 2.2, maxHeaderW + 1.6);
        widths.push(neededW);
      }
    }

    const totalSum = widths.reduce((a, b) => a + b, 0);
    if (totalSum <= usableWidth || fs <= 4.3) {
      // Distribute remaining width to DESCRIPCION (and slightly to numeric/code cols)
      const extra = usableWidth - totalSum;
      if (extra > 0) {
        widths[1] += extra * 0.72;
        const perNum = (extra * 0.28) / 17;
        for (let col = 2; col < 19; col++) {
          widths[col] += perNum;
        }
      } else if (extra < 0) {
        // Scale down proportionally as a last resort if ultra-extreme numbers
        const ratio = usableWidth / totalSum;
        for (let col = 0; col < 19; col++) {
          widths[col] *= ratio;
        }
      }
      chosenBodyFont = Number(fs.toFixed(1));
      chosenHeadFont = Number(headFs.toFixed(1));
      computedWidths = widths;
      break;
    }
  }

  const colStyles: Record<number, { cellWidth: number; halign: 'left' | 'right'; overflow?: 'linebreak' | 'ellipsize' }> = {};
  for (let col = 0; col < 19; col++) {
    colStyles[col] = {
      cellWidth: computedWidths[col],
      halign: col <= 1 ? 'left' : 'right',
      overflow: col <= 1 ? 'linebreak' : 'ellipsize',
    };
  }

  autoTable(pdf, {
    startY: 27,
    margin: { top: 27, left: marginX, right: marginX, bottom: 10 },
    tableWidth: usableWidth,
    theme: 'grid',
    showHead: 'everyPage',
    head: [
      [
        { content: 'CODIGO', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
        { content: 'DESCRIPCION', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
        { content: 'EXISTENCIA INICIAL', colSpan: 3, styles: { halign: 'center', valign: 'middle' } },
        { content: 'ENTRADAS (Compras)', colSpan: 3, styles: { halign: 'center', valign: 'middle' } },
        { content: 'SALIDAS (Ventas)', colSpan: 3, styles: { halign: 'center', valign: 'middle' } },
        { content: 'AUTOCONSUMO', colSpan: 3, styles: { halign: 'center', valign: 'middle' } },
        { content: 'RETIROS', colSpan: 2, styles: { halign: 'center', valign: 'middle' } },
        { content: 'INVENTARIO FINAL', colSpan: 3, styles: { halign: 'center', valign: 'middle' } },
      ],
      [
        'UNID.', 'COSTO UNIT.', 'COSTO TOTAL',
        'UNID.', 'COSTO UNIT.', 'COSTO TOTAL',
        'UNID.', 'COSTO UNIT.', 'COSTO TOTAL',
        'UNID.', 'COSTO UNIT.', 'COSTO TOTAL',
        'UNID.', 'TOTAL',
        'UNID.', 'COSTO UNIT.', 'COSTO TOTAL',
      ],
    ],
    body: bodyRows,
    styles: {
      font: 'helvetica',
      fontSize: chosenBodyFont,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      cellPadding: { top: 1.1, right: 0.9, bottom: 1.1, left: 0.9 },
      overflow: 'linebreak',
      minCellHeight: 5.2,
    },
    headStyles: {
      fillColor: [243, 244, 246],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      fontSize: chosenHeadFont,
      halign: 'center',
      valign: 'middle',
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: { top: 1.1, right: 0.5, bottom: 1.1, left: 0.5 },
    },
    columnStyles: colStyles,
    didDrawPage: () => {
      pdf.setTextColor(0, 0, 0);
      pdf.setFont('helvetica', 'bold');

      pdf.setFontSize(8.5);
      pdf.text(`EMPRESA: ${doc.header.empresa || '____________________________________'}`, marginX, 10);
      pdf.text(`RIF: ${doc.header.rif || '________________________'}`, marginX, 15.5);

      pdf.setFontSize(11);
      pdf.text('CONTROL DE ENTRADAS Y SALIDAS DE INVENTARIOS.', pageWidth / 2 + 12, 10, {
        align: 'center',
      });
      pdf.setFontSize(9.5);
      pdf.text('177 REGLAMENTO DE LA LEY DE ISLR', pageWidth / 2 + 12, 15.5, {
        align: 'center',
      });

      pdf.setFontSize(8.5);
      pdf.text('ARTÍCULO', pageWidth - marginX, 15.5, { align: 'right' });

      pdf.setFontSize(8.5);
      const desdeStr = doc.header.periodoDesde || '______________________';
      const hastaStr = doc.header.periodoHasta || '______________________';
      pdf.text(`PERIODO:   DESDE: ${desdeStr}      HASTA: ${hastaStr}`, marginX, 22);
    },
  });

  const safeName = (doc.header.empresa || 'Planilla_177_SENIAT')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  pdf.save(`${safeName}_Art177_ISLR.pdf`);
}
