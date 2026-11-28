export interface TicketPdfInput {
  idBoleto: number;
  jti: string;
  cooperativaNombre: string;
  cooperativaRuc: string;
  pasajeroNombre: string;
  pasajeroCedula: string;
  pasajeroCorreo: string;
  origen: string;
  destino: string;
  fechaViaje: string;
  horaSalida: string;
  unidadPlaca: string;
  asientos: number[];
  monto: number;
  estado: string;
  fechaCompra: string;
  qrToken: string;
}

export interface SalesReportRow {
  ruta: string;
  boletos: number;
  ingresos: number;
}

export interface PdfGenerator {
  generateTicketPdf(input: TicketPdfInput): Promise<Uint8Array>;
  generateSalesReportPdf(
    cooperativaNombre: string,
    ruc: string,
    rows: SalesReportRow[]
  ): Promise<Uint8Array>;
}
