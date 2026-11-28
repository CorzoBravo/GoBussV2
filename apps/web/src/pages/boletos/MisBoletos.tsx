import { useEffect, useState } from 'react';
import { Calendar, Download, MapPin, QrCode, Smartphone, Ticket, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { apiFetch, isTripInPast } from '../../services/api';

interface BoletoItem {
  idBoleto: number;
  jti: string;
  rutaInfo: string;
  horaSalida: string;
  cooperativaNombre: string;
  fechaViaje: string;
  monto: number;
  cantidadAsientos: number;
  asientos: number[];
  estado: 'EMITIDO' | 'ABORDADO' | 'CANCELADO';
  montoReembolso: number;
  qrToken: string;
}

interface WalletModalData {
  boletoId: number;
  googleWallet: { mode: string; saveUrl: string | null; payloadPreview: unknown };
  appleWallet: { mode: string; downloadPath: string; passJsonPreview: unknown };
}

export const MisBoletos = () => {
  const [boletos, setBoletos] = useState<BoletoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [qrView, setQrView] = useState<BoletoItem | null>(null);
  const [walletView, setWalletView] = useState<WalletModalData | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<BoletoItem[]>('/boletos/mis')
      .then(setBoletos)
      .catch(() => toast.error('Error al cargar tus boletos'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const downloadFile = async (path: string, filename: string) => {
    try {
      const blob = await apiFetch<Blob>(path);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('No se pudo descargar el archivo');
    }
  };

  const openWallet = async (idBoleto: number) => {
    try {
      const data = await apiFetch<Omit<WalletModalData, 'boletoId'>>(`/boletos/${idBoleto}/wallet`);
      setWalletView({ boletoId: idBoleto, ...data });
    } catch {
      toast.error('No se pudo cargar la vista de Wallet');
    }
  };

  const cancelar = async (idBoleto: number) => {
    if (!window.confirm('¿Cancelar este boleto? Los asientos quedarán libres y el QR será invalidado.')) return;
    try {
      const res = await apiFetch<{ montoReembolso: number }>(`/boletos/${idBoleto}/cancelar`, {
        method: 'PATCH',
      });
      toast.success(`Boleto cancelado (Reembolso simulado: $${res.montoReembolso.toFixed(2)})`);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo cancelar');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-2xl border border-surface-200 shadow-sm">
        <h1 className="text-2xl font-bold text-surface-900 flex items-center gap-3">
          <Ticket className="w-7 h-7 text-brand-600" />
          Mis Boletos Digitales
        </h1>
        <p className="text-sm text-surface-500 mt-1">
          Cada pase posee código QR firmado Ed25519, PDF vectorial (Typst) y soporte Wallet.
        </p>
      </div>

      {loading ? (
        <div className="text-center py-12 text-surface-400">Cargando boletos...</div>
      ) : boletos.length === 0 ? (
        <div className="bg-white rounded-2xl border border-surface-200 p-12 text-center text-surface-500">
          No tienes boletos comprados todavía.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {boletos.map((b) => (
            <div key={b.idBoleto} className="bg-white rounded-2xl border border-surface-200 shadow-sm overflow-hidden flex flex-col">
              <div className="p-5 flex-1 space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold bg-surface-100 px-2.5 py-1 rounded-md">
                    Boleto #{b.idBoleto}
                  </span>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                      b.estado === 'ABORDADO'
                        ? 'bg-success-100 text-success-700'
                        : b.estado === 'CANCELADO'
                          ? 'bg-danger-100 text-danger-700'
                          : 'bg-brand-100 text-brand-700'
                    }`}
                  >
                    {b.estado}
                  </span>
                </div>
                <div className="text-xs font-semibold text-brand-600">{b.cooperativaNombre}</div>
                <h3 className="font-bold text-surface-900 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-brand-500" />
                  {b.rutaInfo}
                </h3>
                <div className="text-xs text-surface-600 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" /> {b.fechaViaje} · {b.horaSalida}
                  </div>
                  <div>Asientos: <strong>{b.asientos.join(', ')}</strong></div>
                  <div className="text-base font-black text-surface-900 pt-1">
                    ${b.monto.toFixed(2)}
                    {b.estado === 'CANCELADO' && (
                      <span className="text-xs font-normal text-surface-500 ml-2">
                        (Reembolso: ${b.montoReembolso.toFixed(2)})
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="bg-surface-50 p-3.5 border-t border-surface-100 grid grid-cols-2 gap-2 text-xs">
                <button
                  onClick={() => setQrView(b)}
                  className="py-2 px-3 rounded-xl bg-brand-600 text-white font-semibold flex items-center justify-center gap-1.5"
                >
                  <QrCode className="w-3.5 h-3.5" /> Ver QR
                </button>
                <button
                  onClick={() => downloadFile(`/boletos/${b.idBoleto}/pdf`, `boleto_${b.idBoleto}.pdf`)}
                  className="py-2 px-3 rounded-xl bg-white border border-surface-200 font-semibold flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> PDF Typst
                </button>
                <button
                  onClick={() => openWallet(b.idBoleto)}
                  className="py-2 px-3 rounded-xl bg-white border border-surface-200 font-semibold flex items-center justify-center gap-1.5"
                >
                  <Smartphone className="w-3.5 h-3.5" /> Wallet
                </button>
                {b.estado === 'EMITIDO' &&
                  (isTripInPast(b.fechaViaje, b.horaSalida) ? (
                    <span className="py-2 px-3 rounded-xl bg-surface-100 text-surface-500 font-semibold text-center">
                      Salida cumplida
                    </span>
                  ) : (
                    <button
                      onClick={() => cancelar(b.idBoleto)}
                      className="py-2 px-3 rounded-xl bg-white border border-danger-200 text-danger-600 font-semibold"
                    >
                      Cancelar
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {qrView && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 text-center space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-lg">QR de Abordaje · #{qrView.idBoleto}</h3>
              <button onClick={() => setQrView(null)}><X className="w-5 h-5" /></button>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-surface-200 inline-block">
              <QRCodeSVG value={qrView.qrToken} size={220} level="M" />
            </div>
            <p className="text-xs text-surface-500">
              {qrView.rutaInfo} · Asientos {qrView.asientos.join(', ')}
            </p>
            <div className="text-[10px] font-mono bg-surface-100 p-2 rounded-lg break-all text-surface-600">
              {qrView.qrToken}
            </div>
          </div>
        </div>
      )}

      {walletView && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-lg">Billetera Móvil (Google / Apple Wallet)</h3>
              <button onClick={() => setWalletView(null)}><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {walletView.googleWallet.saveUrl ? (
                <a
                  href={walletView.googleWallet.saveUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="py-3 px-4 rounded-xl bg-black text-white font-bold text-sm text-center"
                >
                  Agregar a Google Wallet
                </a>
              ) : (
                <div className="p-3 rounded-xl bg-surface-100 text-xs text-surface-600">
                  <strong>Google Wallet ({walletView.googleWallet.mode}):</strong> Agrega `GOOGLE_WALLET_*` en `.env` para enlace directo; el objeto TransitObject ya se generó.
                </div>
              )}
              <button
                onClick={() =>
                  downloadFile(
                    `/boletos/${walletView.boletoId}/wallet/apple.pkpass`,
                    `gobuss_boleto_${walletView.boletoId}.pkpass`
                  )
                }
                className="py-3 px-4 rounded-xl bg-brand-700 text-white font-bold text-sm"
              >
                Descargar Apple .pkpass
              </button>
            </div>
            <pre className="text-[11px] bg-surface-900 text-surface-100 p-3 rounded-xl overflow-auto max-h-56">
              {JSON.stringify(walletView.appleWallet.passJsonPreview, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
