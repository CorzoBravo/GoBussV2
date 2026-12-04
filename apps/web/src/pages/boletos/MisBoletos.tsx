import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Ban,
  Calendar,
  CheckCircle2,
  Download,
  MapPin,
  QrCode,
  Smartphone,
  Ticket,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { apiFetch, isTripInPast } from '../../services/api';
import { EmptyState, ErrorBanner, PageHeader } from '../../components/PageState';
import { formatCurrencyEC, formatTripDateShort } from '../../utils/format';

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

const ESTADO_BADGE: Record<BoletoItem['estado'], { label: string; className: string; icon: typeof Ticket }> = {
  EMITIDO: {
    label: 'Emitido',
    className: 'bg-brand-50 text-brand-800 border border-brand-200',
    icon: Ticket,
  },
  ABORDADO: {
    label: 'Abordado',
    className: 'bg-success-50 text-success-800 border border-success-200',
    icon: CheckCircle2,
  },
  CANCELADO: {
    label: 'Cancelado',
    className: 'bg-danger-50 text-danger-800 border border-danger-200',
    icon: Ban,
  },
};

export const MisBoletos = () => {
  const [boletos, setBoletos] = useState<BoletoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [qrView, setQrView] = useState<BoletoItem | null>(null);
  const [walletView, setWalletView] = useState<WalletModalData | null>(null);
  const [cancelTarget, setCancelTarget] = useState<BoletoItem | null>(null);
  const [canceling, setCanceling] = useState(false);

  const qrDialogRef = useRef<HTMLDialogElement | null>(null);
  const walletDialogRef = useRef<HTMLDialogElement | null>(null);
  const cancelDialogRef = useRef<HTMLDialogElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiFetch<BoletoItem[]>('/boletos/mis');
      setBoletos(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No pudimos cargar tus boletos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const dialog = qrDialogRef.current;
    if (!dialog) return;
    if (qrView && !dialog.open) dialog.showModal();
    else if (!qrView && dialog.open) dialog.close();
  }, [qrView]);

  useEffect(() => {
    const dialog = walletDialogRef.current;
    if (!dialog) return;
    if (walletView && !dialog.open) dialog.showModal();
    else if (!walletView && dialog.open) dialog.close();
  }, [walletView]);

  useEffect(() => {
    const dialog = cancelDialogRef.current;
    if (!dialog) return;
    if (cancelTarget && !dialog.open) dialog.showModal();
    else if (!cancelTarget && dialog.open) dialog.close();
  }, [cancelTarget]);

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
      toast.error('No se pudo cargar la billetera móvil');
    }
  };

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    setCanceling(true);
    try {
      const res = await apiFetch<{ montoReembolso: number }>(`/boletos/${cancelTarget.idBoleto}/cancelar`, {
        method: 'PATCH',
      });
      toast.success(`Boleto cancelado (reembolso simulado: ${formatCurrencyEC(res.montoReembolso)})`);
      setCancelTarget(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo cancelar el boleto');
    } finally {
      setCanceling(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Mis boletos digitales"
        subtitle="Presenta tu código QR al conductor al abordar o descarga tu copia en PDF."
        actions={
          <Link to="/dashboard/boletos" className="gb-btn-primary">
            Comprar otro boleto
          </Link>
        }
      />

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={load} />}

      {loading ? (
        <div role="status" aria-live="polite" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <span className="sr-only">Cargando tus boletos...</span>
          {[1, 2, 3].map((item) => (
            <div key={item} className="gb-panel p-5 space-y-3">
              <div className="h-4 w-28 gb-skeleton" />
              <div className="h-5 w-44 gb-skeleton" />
              <div className="h-4 w-36 gb-skeleton" />
              <div className="h-9 w-full gb-skeleton" />
            </div>
          ))}
        </div>
      ) : !errorMsg && boletos.length === 0 ? (
        <EmptyState
          title="Todavía no tienes boletos comprados."
          description="Busca una ruta interprovincial y reserva tus asientos en minutos."
          action={
            <Link to="/dashboard/boletos" className="gb-btn-primary">
              Buscar salidas
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {boletos.map((b) => {
            const badge = ESTADO_BADGE[b.estado];
            const BadgeIcon = badge.icon;
            return (
              <article key={b.idBoleto} className="gb-panel overflow-hidden flex flex-col">
                <div className="p-5 flex-1 space-y-3">
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-xs font-semibold bg-surface-100 text-surface-800 px-2.5 py-1 rounded-md tabular-nums">
                      Boleto #{b.idBoleto}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-md ${badge.className}`}
                    >
                      <BadgeIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      {badge.label}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-brand-700">{b.cooperativaNombre}</div>
                  <h2 className="font-bold text-surface-900 flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-brand-600 shrink-0" aria-hidden="true" />
                    <span>{b.rutaInfo}</span>
                  </h2>
                  <div className="text-xs text-surface-700 space-y-1 tabular-nums">
                    <div className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                      {formatTripDateShort(b.fechaViaje)} · {b.horaSalida}
                    </div>
                    <div>
                      Asientos: <strong>{b.asientos.join(', ')}</strong>
                    </div>
                    <div className="text-base font-black text-surface-900 pt-1">
                      {formatCurrencyEC(b.monto)}
                      {b.estado === 'CANCELADO' && (
                        <span className="text-xs font-medium text-surface-600 ml-2">
                          (Reembolso: {formatCurrencyEC(b.montoReembolso)})
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="bg-surface-50 p-3.5 border-t border-surface-200 grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setQrView(b)}
                    className="gb-btn-primary min-h-[38px] px-3 py-1.5 text-xs"
                  >
                    <QrCode className="w-3.5 h-3.5" aria-hidden="true" /> Ver QR
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadFile(`/boletos/${b.idBoleto}/pdf`, `boleto_${b.idBoleto}.pdf`)}
                    className="gb-btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" /> Descargar PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => openWallet(b.idBoleto)}
                    className="gb-btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
                  >
                    <Smartphone className="w-3.5 h-3.5" aria-hidden="true" /> Billetera
                  </button>
                  {b.estado === 'EMITIDO' &&
                    (isTripInPast(b.fechaViaje, b.horaSalida) ? (
                      <span className="min-h-[38px] px-3 py-1.5 rounded-lg bg-surface-100 text-surface-600 font-semibold inline-flex items-center justify-center">
                        Salida cumplida
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setCancelTarget(b)}
                        className="gb-btn-danger min-h-[38px] px-3 py-1.5 text-xs"
                      >
                        Cancelar boleto
                      </button>
                    ))}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <dialog
        ref={qrDialogRef}
        aria-labelledby="qr-dialog-title"
        onCancel={(e) => {
          e.preventDefault();
          setQrView(null);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) setQrView(null);
        }}
        className="rounded-2xl border border-surface-200 bg-white p-6 max-w-sm w-[calc(100%-2rem)] shadow-2xl backdrop:bg-surface-950/60"
      >
        {qrView && (
          <div className="text-center space-y-4">
            <div className="flex justify-between items-center gap-2">
              <h2 id="qr-dialog-title" className="font-bold text-lg text-surface-900 tabular-nums">
                QR de abordaje · #{qrView.idBoleto}
              </h2>
              <button
                type="button"
                onClick={() => setQrView(null)}
                aria-label="Cerrar código QR"
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-surface-600 hover:bg-surface-100"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="bg-white p-4 rounded-xl border border-surface-200 inline-block">
              <QRCodeSVG value={qrView.qrToken} size={220} level="M" />
            </div>
            <p className="text-xs text-surface-700 tabular-nums">
              {qrView.rutaInfo} · Asientos {qrView.asientos.join(', ')}
            </p>
            <details className="text-left">
              <summary className="text-xs font-semibold text-surface-700 cursor-pointer py-1">
                Código verificable en texto
              </summary>
              <div className="mt-2 text-[11px] font-mono bg-surface-100 p-2.5 rounded-lg break-all text-surface-700">
                {qrView.qrToken}
              </div>
            </details>
          </div>
        )}
      </dialog>

      <dialog
        ref={walletDialogRef}
        aria-labelledby="wallet-dialog-title"
        onCancel={(e) => {
          e.preventDefault();
          setWalletView(null);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) setWalletView(null);
        }}
        className="rounded-2xl border border-surface-200 bg-white p-6 max-w-lg w-[calc(100%-2rem)] shadow-2xl backdrop:bg-surface-950/60"
      >
        {walletView && (
          <div className="space-y-4">
            <div className="flex justify-between items-center gap-2">
              <h2 id="wallet-dialog-title" className="font-bold text-lg text-surface-900">
                Billetera móvil
              </h2>
              <button
                type="button"
                onClick={() => setWalletView(null)}
                aria-label="Cerrar billetera móvil"
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-surface-600 hover:bg-surface-100"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {walletView.googleWallet.saveUrl ? (
                <a
                  href={walletView.googleWallet.saveUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[44px] py-2.5 px-4 rounded-lg bg-surface-900 text-white font-bold text-sm inline-flex items-center justify-center"
                >
                  Agregar a Google Wallet
                </a>
              ) : (
                <div className="p-3 rounded-lg bg-surface-100 text-xs text-surface-700">
                  <strong>Google Wallet ({walletView.googleWallet.mode}):</strong> el pase está listo para usarse cuando las credenciales estén configuradas.
                </div>
              )}
              <button
                type="button"
                onClick={() =>
                  downloadFile(
                    `/boletos/${walletView.boletoId}/wallet/apple.pkpass`,
                    `gobuss_boleto_${walletView.boletoId}.pkpass`
                  )
                }
                className="gb-btn-primary"
              >
                Descargar Apple .pkpass
              </button>
            </div>
            <details>
              <summary className="text-xs font-semibold text-surface-700 cursor-pointer py-1">
                Detalles técnicos del pase
              </summary>
              <pre className="mt-2 text-[11px] bg-surface-900 text-surface-100 p-3 rounded-lg overflow-auto max-h-56">
                {JSON.stringify(walletView.appleWallet.passJsonPreview, null, 2)}
              </pre>
            </details>
          </div>
        )}
      </dialog>

      <dialog
        ref={cancelDialogRef}
        aria-labelledby="cancel-dialog-title"
        onCancel={(e) => {
          e.preventDefault();
          if (!canceling) setCancelTarget(null);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget && !canceling) setCancelTarget(null);
        }}
        className="rounded-2xl border border-surface-200 bg-white p-6 max-w-md w-[calc(100%-2rem)] shadow-2xl backdrop:bg-surface-950/60"
      >
        {cancelTarget && (
          <div className="space-y-4">
            <h2 id="cancel-dialog-title" className="text-lg font-bold text-surface-900 tabular-nums">
              Cancelar boleto #{cancelTarget.idBoleto}
            </h2>
            <p className="text-sm text-surface-700">
              Se liberarán los asientos ({cancelTarget.asientos.join(', ')}) para el viaje {cancelTarget.rutaInfo} y el código QR dejará de ser válido.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={canceling}
                onClick={() => setCancelTarget(null)}
                className="gb-btn-secondary"
              >
                Mantener boleto
              </button>
              <button
                type="button"
                disabled={canceling}
                onClick={confirmCancel}
                className="min-h-[42px] px-4 py-2 rounded-lg bg-danger-600 hover:bg-danger-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
              >
                {canceling ? 'Cancelando...' : 'Confirmar cancelación'}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
};
