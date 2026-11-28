import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler';
import QRCode from 'qrcode';
import type { PdfGenerator, SalesReportRow, TicketPdfInput } from './pdf-types';

export type { PdfGenerator, SalesReportRow, TicketPdfInput };

let compilerInstance: NodeCompiler | null = null;

function getCompiler(): NodeCompiler {
  if (!compilerInstance) {
    compilerInstance = NodeCompiler.create();
  }
  return compilerInstance;
}

function escapeTypst(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/#/g, '\\#')
    .replace(/\$/g, '\\$');
}

async function compileTypstToPdf(mainFileContent: string): Promise<Uint8Array> {
  if (process.env.TYPST_BIN) {
    const proc = Bun.spawn({
      cmd: [process.env.TYPST_BIN, 'compile', '-', '-'],
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe',
    });
    proc.stdin.write(mainFileContent);
    proc.stdin.flush();
    proc.stdin.end();
    const code = await proc.exited;
    if (code !== 0) {
      const err = await new Response(proc.stderr).text();
      throw new Error(`Error Typst CLI: ${err}`);
    }
    return new Uint8Array(await new Response(proc.stdout).arrayBuffer());
  }

  const compiler = getCompiler();
  const pdfBuffer = compiler.pdf({ mainFileContent });
  return new Uint8Array(pdfBuffer);
}

export async function generateQrSvg(qrToken: string): Promise<string> {
  return QRCode.toString(qrToken, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 240,
  });
}

export async function generateQrPng(qrToken: string): Promise<Uint8Array> {
  const buf = await QRCode.toBuffer(qrToken, {
    type: 'png',
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 320,
  });
  return new Uint8Array(buf);
}

export async function generateTicketPdf(input: TicketPdfInput): Promise<Uint8Array> {
  const qrSvg = await generateQrSvg(input.qrToken);
  const qrSvgB64 = Buffer.from(qrSvg, 'utf8').toString('base64');
  const asientosStr = input.asientos.join(', ');

  const typstSource = `
#set page(paper: "a5", margin: (x: 12mm, y: 12mm))
#set text(font: "DejaVu Sans", size: 9.5pt, fill: rgb("#1c1917"))

#let brand = rgb("#0284c7")
#let brandDark = rgb("#075985")
#let muted = rgb("#57534e")
#let cardBg = rgb("#f8fafc")
#let qrBytes = bytes("${qrSvgB64}")

// Nota: base64 en Typst 0.13 requiere decode; usamos texto SVG directo escapado para compatibilidad universal
`;
  // Usar SVG directo incrustado como cadena UTF-8 en Typst bytes(...)
  const escapedSvg = qrSvg.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  void typstSource;
  void qrSvgB64;

  const doc = `
#set page(paper: "a5", margin: (x: 11mm, y: 11mm))
#set text(size: 9.5pt, fill: rgb("#1c1917"))

#let brand = rgb("#0284c7")
#let brandDark = rgb("#0c4a6e")
#let muted = rgb("#57534e")
#let bgSoft = rgb("#f0f9ff")
#let borderCol = rgb("#cbd5e1")
#let qrRaw = "${escapedSvg}"

#box(
  width: 100%,
  fill: brandDark,
  radius: (top: 8pt),
  inset: 12pt,
)[
  #grid(
    columns: (1fr, auto),
    align: (left + horizon, right + horizon),
    [
      #text(fill: white, size: 15pt, weight: "bold")[GOBUSS]
      #linebreak()
      #text(fill: rgb("#bae6fd"), size: 8.5pt)[PASE DE ABORDAR DIGITAL · ${escapeTypst(input.cooperativaNombre)}]
    ],
    [
      #box(fill: rgb("#0ea5e9"), radius: 4pt, inset: (x: 8pt, y: 4pt))[
        #text(fill: white, weight: "bold", size: 8.5pt)[BOLETO #${input.idBoleto}]
      ]
    ]
  )
]

#box(
  width: 100%,
  stroke: (x: 1pt + borderCol, bottom: 1pt + borderCol),
  radius: (bottom: 8pt),
  inset: 12pt,
)[
  #grid(
    columns: (1fr, auto, 1fr),
    align: (left + horizon, center + horizon, right + horizon),
    [
      #text(size: 7.5pt, fill: muted, weight: "bold")[ORIGEN]
      #linebreak()
      #text(size: 13pt, weight: "bold", fill: brandDark)[${escapeTypst(input.origen)}]
    ],
    [
      #text(size: 14pt, weight: "bold", fill: brand)[--->]
    ],
    [
      #text(size: 7.5pt, fill: muted, weight: "bold")[DESTINO]
      #linebreak()
      #text(size: 13pt, weight: "bold", fill: brandDark)[${escapeTypst(input.destino)}]
    ]
  )

  #v(8pt)
  #line(length: 100%, stroke: (paint: borderCol, dash: "dashed"))
  #v(8pt)

  #grid(
    columns: (1fr, 1fr, 1fr),
    gutter: 8pt,
    [
      #text(size: 7.5pt, fill: muted)[FECHA DE VIAJE]
      #linebreak()
      #text(weight: "bold")[${escapeTypst(input.fechaViaje)}]
    ],
    [
      #text(size: 7.5pt, fill: muted)[HORA SALIDA]
      #linebreak()
      #text(weight: "bold")[${escapeTypst(input.horaSalida)}]
    ],
    [
      #text(size: 7.5pt, fill: muted)[UNIDAD / PLACA]
      #linebreak()
      #text(weight: "bold")[${escapeTypst(input.unidadPlaca)}]
    ],
    [
      #text(size: 7.5pt, fill: muted)[PASAJERO]
      #linebreak()
      #text(weight: "bold")[${escapeTypst(input.pasajeroNombre)}]
    ],
    [
      #text(size: 7.5pt, fill: muted)[CÉDULA]
      #linebreak()
      #text(weight: "bold")[${escapeTypst(input.pasajeroCedula)}]
    ],
    [
      #text(size: 7.5pt, fill: muted)[ASIENTOS]
      #linebreak()
      #text(weight: "bold", fill: brand)[${escapeTypst(asientosStr)}]
    ]
  )

  #v(10pt)
  #box(
    width: 100%,
    fill: bgSoft,
    radius: 6pt,
    inset: 10pt,
  )[
    #grid(
      columns: (1fr, auto),
      align: (left + horizon, right + horizon),
      [
        #text(size: 8pt, fill: muted, weight: "bold")[VERIFICACIÓN CRIPTOGRÁFICA Ed25519]
        #linebreak()
        #text(size: 7.5pt, fill: muted)[ID Único: ${escapeTypst(input.jti)}]
        #linebreak()
        #text(size: 8.5pt, weight: "bold", fill: brandDark)[Estado: ${escapeTypst(input.estado)}]
        #linebreak()
        #v(4pt)
        #text(size: 8pt, fill: muted)[Total (simulado): ]
        #text(size: 12pt, weight: "bold", fill: rgb("#059669"))[\\$${input.monto.toFixed(2)}]
      ],
      [
        #box(fill: white, inset: 4pt, radius: 4pt, stroke: 0.6pt + borderCol)[
          #image(bytes(qrRaw), format: "svg", width: 28mm)
        ]
      ]
    )
  ]

  #v(8pt)
  #align(center)[
    #text(size: 7.5pt, fill: muted)[
      Presenta este código QR al abordar. Válido para un único ingreso · RUC Coop: ${escapeTypst(input.cooperativaRuc)}
    ]
  ]
]
`;

  return compileTypstToPdf(doc);
}

export async function generateSalesReportPdf(
  cooperativaNombre: string,
  ruc: string,
  rows: SalesReportRow[]
): Promise<Uint8Array> {
  const totalBoletos = rows.reduce((acc, r) => acc + r.boletos, 0);
  const totalIngresos = rows.reduce((acc, r) => acc + r.ingresos, 0);

  const tableRows = rows
    .map(
      (r) =>
        `[${escapeTypst(r.ruta)}], [${r.boletos}], [\\$${r.ingresos.toFixed(2)}],`
    )
    .join('\n    ');

  const doc = `
#set page(paper: "a4", margin: 18mm)
#set text(size: 10pt, fill: rgb("#1c1917"))

= Reporte de Ventas por Ruta — GoBuss
*Cooperativa:* ${escapeTypst(cooperativaNombre)} (RUC: ${escapeTypst(ruc)}) \\
*Generado:* ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC

#v(10pt)
#table(
  columns: (2fr, 1fr, 1fr),
  inset: 8pt,
  align: (left, center, right),
  fill: (x, y) => if y == 0 { rgb("#0284c7") } else if calc.odd(y) { rgb("#f8fafc") } else { white },
  table.header(
    text(fill: white, weight: "bold")[Ruta],
    text(fill: white, weight: "bold")[Boletos],
    text(fill: white, weight: "bold")[Ingresos]
  ),
  ${tableRows || '[Sin ventas registradas], [0], [\\$0.00],'}
  table.footer(
    [*TOTAL*], [*${totalBoletos}*], [*\\$${totalIngresos.toFixed(2)}*]
  )
)
`;

  return compileTypstToPdf(doc);
}

export const typstPdfGenerator: PdfGenerator = {
  generateTicketPdf,
  generateSalesReportPdf,
};
