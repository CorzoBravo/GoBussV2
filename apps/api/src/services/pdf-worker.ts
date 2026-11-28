import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import type { PdfGenerator, SalesReportRow, TicketPdfInput } from './pdf-types';

function winAnsiSafe(value: string): string {
  return value
    .replace(/[—–]/g, '-')
    .replace(/[•·]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

function drawQrModules(
  page: ReturnType<PDFDocument['addPage']>,
  qrToken: string,
  x: number,
  y: number,
  sizePt: number
) {
  const qr = QRCode.create(qrToken, { errorCorrectionLevel: 'M' });
  const count = qr.modules.size;
  const quiet = 2;
  const cell = sizePt / (count + quiet * 2);

  page.drawRectangle({
    x,
    y,
    width: sizePt,
    height: sizePt,
    color: rgb(1, 1, 1),
    borderColor: rgb(0.8, 0.85, 0.9),
    borderWidth: 0.75,
  });

  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.modules.get(row, col)) {
        page.drawRectangle({
          x: x + (col + quiet) * cell,
          y: y + sizePt - (row + quiet + 1) * cell,
          width: cell + 0.05,
          height: cell + 0.05,
          color: rgb(0.08, 0.09, 0.11),
        });
      }
    }
  }
}

export async function generateWorkerTicketPdf(input: TicketPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  // A5 portrait: 419.53 x 595.28 pt
  const page = doc.addPage([419.53, 595.28]);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const brand = rgb(0.008, 0.518, 0.78);
  const brandDark = rgb(0.027, 0.349, 0.522);
  const textDark = rgb(0.11, 0.098, 0.09);
  const muted = rgb(0.34, 0.325, 0.306);
  const border = rgb(0.886, 0.91, 0.941);
  const surface = rgb(0.973, 0.98, 0.988);

  const margin = 28;
  const contentW = 419.53 - margin * 2;

  // Header
  page.drawRectangle({
    x: margin,
    y: 595.28 - margin - 62,
    width: contentW,
    height: 62,
    color: brandDark,
  });
  page.drawText('GoBuss', {
    x: margin + 14,
    y: 595.28 - margin - 28,
    size: 18,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText(winAnsiSafe(`PASE DE ABORDAR DIGITAL - ${input.cooperativaNombre}`), {
    x: margin + 14,
    y: 595.28 - margin - 47,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.73, 0.9, 0.99),
  });
  page.drawText(`#${input.idBoleto}`, {
    x: margin + contentW - 60,
    y: 595.28 - margin - 30,
    size: 13,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  // Route banner
  const routeY = 595.28 - margin - 118;
  page.drawRectangle({
    x: margin,
    y: routeY,
    width: contentW,
    height: 46,
    color: surface,
    borderColor: border,
    borderWidth: 1,
  });
  page.drawText('ORIGEN', {
    x: margin + 12,
    y: routeY + 31,
    size: 7.5,
    font: fontRegular,
    color: muted,
  });
  page.drawText(winAnsiSafe(input.origen), {
    x: margin + 12,
    y: routeY + 13,
    size: 12,
    font: fontBold,
    color: brandDark,
  });
  page.drawText('->', {
    x: margin + contentW / 2 - 10,
    y: routeY + 16,
    size: 13,
    font: fontBold,
    color: brand,
  });
  page.drawText('DESTINO', {
    x: margin + contentW - 140,
    y: routeY + 31,
    size: 7.5,
    font: fontRegular,
    color: muted,
  });
  page.drawText(winAnsiSafe(input.destino), {
    x: margin + contentW - 140,
    y: routeY + 13,
    size: 12,
    font: fontBold,
    color: brandDark,
  });

  // Details box
  const infoY = routeY - 122;
  page.drawRectangle({
    x: margin,
    y: infoY,
    width: contentW,
    height: 112,
    borderColor: border,
    borderWidth: 1,
  });

  const rows: Array<[string, string, string, string]> = [
    ['FECHA DE VIAJE', input.fechaViaje, 'HORA SALIDA', input.horaSalida],
    ['UNIDAD / PLACA', input.unidadPlaca, 'ASIENTOS', input.asientos.join(', ')],
    ['PASAJERO', input.pasajeroNombre, 'CEDULA', input.pasajeroCedula],
  ];

  rows.forEach(([l1, v1, l2, v2], idx) => {
    const y = infoY + 88 - idx * 34;
    page.drawText(winAnsiSafe(l1), { x: margin + 12, y: y + 10, size: 7, font: fontRegular, color: muted });
    page.drawText(winAnsiSafe(v1), { x: margin + 12, y: y - 3, size: 9.5, font: fontBold, color: textDark });
    page.drawText(winAnsiSafe(l2), { x: margin + contentW / 2 + 10, y: y + 10, size: 7, font: fontRegular, color: muted });
    page.drawText(winAnsiSafe(v2), {
      x: margin + contentW / 2 + 10,
      y: y - 3,
      size: 9.5,
      font: fontBold,
      color: idx === 1 ? brand : textDark,
    });
  });

  // QR + total block
  const qrBoxY = infoY - 186;
  page.drawRectangle({
    x: margin,
    y: qrBoxY,
    width: contentW,
    height: 174,
    color: surface,
    borderColor: border,
    borderWidth: 1,
  });

  page.drawText('CODIGO QR VERIFICABLE (Ed25519 OFFLINE)', {
    x: margin + 14,
    y: qrBoxY + 148,
    size: 8,
    font: fontBold,
    color: brandDark,
  });
  page.drawText(winAnsiSafe(`ID Unico: ${input.jti}`), {
    x: margin + 14,
    y: qrBoxY + 128,
    size: 7.5,
    font: fontRegular,
    color: muted,
  });
  page.drawText(winAnsiSafe(`Estado: ${input.estado}`), {
    x: margin + 14,
    y: qrBoxY + 108,
    size: 9,
    font: fontBold,
    color: brandDark,
  });
  page.drawText(`Total pagado: $${input.monto.toFixed(2)}`, {
    x: margin + 14,
    y: qrBoxY + 84,
    size: 12,
    font: fontBold,
    color: textDark,
  });
  page.drawText(winAnsiSafe(`Emitido: ${input.fechaCompra.slice(0, 19).replace('T', ' ')}`), {
    x: margin + 14,
    y: qrBoxY + 62,
    size: 7.5,
    font: fontRegular,
    color: muted,
  });

  drawQrModules(page, input.qrToken, margin + contentW - 142, qrBoxY + 18, 128);

  page.drawText(
    winAnsiSafe(
      `Presenta este codigo QR al abordar. Valido para un unico ingreso - RUC Coop: ${input.cooperativaRuc}`
    ),
    {
      x: margin + 12,
      y: qrBoxY - 22,
      size: 7.5,
      font: fontRegular,
      color: muted,
    }
  );

  return doc.save();
}

export async function generateWorkerSalesReportPdf(
  cooperativaNombre: string,
  ruc: string,
  rows: SalesReportRow[]
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  // A4 portrait: 595.28 x 841.89 pt
  const page = doc.addPage([595.28, 841.89]);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const brand = rgb(0.008, 0.518, 0.78);
  const textDark = rgb(0.11, 0.098, 0.09);
  const muted = rgb(0.34, 0.325, 0.306);

  const margin = 42;
  const contentW = 595.28 - margin * 2;
  let y = 841.89 - margin;

  page.drawText('Reporte de Ventas por Ruta - GoBuss', {
    x: margin,
    y: y - 16,
    size: 16,
    font: fontBold,
    color: textDark,
  });
  y -= 36;
  page.drawText(winAnsiSafe(`Cooperativa: ${cooperativaNombre} (RUC: ${ruc})`), {
    x: margin,
    y,
    size: 10,
    font: fontRegular,
    color: textDark,
  });
  y -= 16;
  page.drawText(`Generado: ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC`, {
    x: margin,
    y,
    size: 9,
    font: fontRegular,
    color: muted,
  });
  y -= 28;

  // Table header
  page.drawRectangle({ x: margin, y: y - 22, width: contentW, height: 24, color: brand });
  page.drawText('Ruta', { x: margin + 10, y: y - 14, size: 10, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText('Boletos', { x: margin + 320, y: y - 14, size: 10, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText('Ingresos', { x: margin + 430, y: y - 14, size: 10, font: fontBold, color: rgb(1, 1, 1) });
  y -= 24;

  const displayRows = rows.length > 0 ? rows : [{ ruta: 'Sin ventas registradas', boletos: 0, ingresos: 0 }];
  for (let i = 0; i < displayRows.length; i++) {
    const r = displayRows[i];
    if (y < 70) break;
    if (i % 2 === 1) {
      page.drawRectangle({ x: margin, y: y - 20, width: contentW, height: 22, color: rgb(0.973, 0.98, 0.988) });
    }
    page.drawText(winAnsiSafe(r.ruta), { x: margin + 10, y: y - 13, size: 9.5, font: fontRegular, color: textDark });
    page.drawText(String(r.boletos), { x: margin + 320, y: y - 13, size: 9.5, font: fontRegular, color: textDark });
    page.drawText(`$${r.ingresos.toFixed(2)}`, {
      x: margin + 430,
      y: y - 13,
      size: 9.5,
      font: fontRegular,
      color: textDark,
    });
    y -= 22;
  }

  const totalBoletos = rows.reduce((acc, r) => acc + r.boletos, 0);
  const totalIngresos = rows.reduce((acc, r) => acc + r.ingresos, 0);
  page.drawRectangle({
    x: margin,
    y: y - 24,
    width: contentW,
    height: 24,
    color: rgb(0.93, 0.96, 0.99),
  });
  page.drawText('TOTAL', { x: margin + 10, y: y - 16, size: 10, font: fontBold, color: textDark });
  page.drawText(String(totalBoletos), { x: margin + 320, y: y - 16, size: 10, font: fontBold, color: textDark });
  page.drawText(`$${totalIngresos.toFixed(2)}`, {
    x: margin + 430,
    y: y - 16,
    size: 10,
    font: fontBold,
    color: textDark,
  });

  return doc.save();
}

export const workerPdfGenerator: PdfGenerator = {
  generateTicketPdf: generateWorkerTicketPdf,
  generateSalesReportPdf: generateWorkerSalesReportPdf,
};
