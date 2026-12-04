import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Radio, ShoppingCart, Ticket, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import { buildPurchaseContext } from '../../services/geo';
import { ErrorBanner } from '../../components/PageState';
import { formatCurrencyEC, formatTripDateShort } from '../../utils/format';

interface Asiento {
  id: number;
  numeroAsiento: number;
  estado: 'DISPONIBLE' | 'RESERVADO' | 'OCUPADO' | 'ABORDADO';
  esMio: boolean;
  tiempoRestanteSegundos: number | null;
}

interface HorarioDetalle {
  idHorario: number;
  fecha: string;
  horaSalida: string;
  precio: number;
  cooperativaNombre: string;
  origenNombre: string;
  destinoNombre: string;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  horarioId: number;
}

export const AsientosModal = ({ isOpen, onClose, horarioId }: Props) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [asientos, setAsientos] = useState<Asiento[]>([]);
  const [horario, setHorario] = useState<HorarioDetalle | null>(null);
  const [selectedNums, setSelectedNums] = useState<number[]>([]);
  const [step, setStep] = useState<'SELECCION' | 'PAGO'>('SELECCION');
  const [loadingSeats, setLoadingSeats] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);
  const [successBoleto, setSuccessBoleto] = useState<{
    idBoleto: number;
    rutaInfo: string;
    fechaViaje: string;
    cantidadAsientos: number;
    monto: number;
  } | null>(null);

  const loadSnapshotFallback = useCallback(async () => {
    setLoadingSeats(true);
    setLoadError(null);
    try {
      const [detalle, seats] = await Promise.all([
        apiFetch<HorarioDetalle>(`/horarios/${horarioId}`),
        apiFetch<Asiento[]>(`/horarios/${horarioId}/asientos`),
      ]);
      setHorario(detalle);
      setAsientos(seats);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'No pudimos cargar el mapa de asientos.');
    } finally {
      setLoadingSeats(false);
    }
  }, [horarioId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !horarioId) return;
    setSelectedNums([]);
    setSuccessBoleto(null);
    setStep('SELECCION');
    setLoadingSeats(true);
    setLoadError(null);

    apiFetch<HorarioDetalle>(`/horarios/${horarioId}`).then(setHorario).catch(() => {});

    const base = import.meta.env.VITE_API_URL || '/api';
    const es = new EventSource(`${base}/horarios/${horarioId}/asientos/stream`, { withCredentials: true });
    es.addEventListener('snapshot', (e) => {
      setSseConnected(true);
      setAsientos(JSON.parse(e.data));
      setLoadingSeats(false);
      setLoadError(null);
    });
    es.addEventListener('seat_update', (e) => {
      const payload = JSON.parse(e.data) as { asientos: Asiento[] };
      setAsientos(payload.asientos);
    });
    es.onerror = () => {
      setSseConnected(false);
      apiFetch<Asiento[]>(`/horarios/${horarioId}/asientos`)
        .then((seats) => {
          setAsientos(seats);
          setLoadError(null);
        })
        .catch(() => {
          setLoadError('No pudimos conectar con el estado de asientos en tiempo real.');
        })
        .finally(() => setLoadingSeats(false));
    };

    return () => {
      es.close();
    };
  }, [isOpen, horarioId]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => {
      setAsientos((prev) =>
        prev.map((a) =>
          a.tiempoRestanteSegundos && a.tiempoRestanteSegundos > 0
            ? { ...a, tiempoRestanteSegundos: a.tiempoRestanteSegundos - 1 }
            : a
        )
      );
    }, 1000);
    return () => clearInterval(timer);
  }, [isOpen]);

  if (!isOpen) return null;

  const toggleSeat = async (seat: Asiento) => {
    const isMine = selectedNums.includes(seat.numeroAsiento) || (seat.estado === 'RESERVADO' && seat.esMio);
    if (isMine) {
      try {
        await apiFetch('/reservas', {
          method: 'DELETE',
          body: JSON.stringify({ horarioId, asientosNumeros: [seat.numeroAsiento] }),
        });
        setSelectedNums((prev) => prev.filter((n) => n !== seat.numeroAsiento));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Error al liberar asiento');
      }
      return;
    }

    if (seat.estado !== 'DISPONIBLE') {
      toast.error('Este asiento no está disponible');
      return;
    }
    const heldCount = new Set([
      ...selectedNums,
      ...asientos.filter((a) => a.estado === 'RESERVADO' && a.esMio).map((a) => a.numeroAsiento),
    ]).size;
    if (heldCount >= 4) {
      toast.info('Máximo 4 asientos por compra');
      return;
    }

    try {
      await apiFetch('/reservas', {
        method: 'POST',
        body: JSON.stringify({ horarioId, asientosNumeros: [seat.numeroAsiento] }),
      });
      setSelectedNums((prev) => [...prev, seat.numeroAsiento]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Asiento tomado por otro usuario');
    }
  };

  const handleClose = async () => {
    if (!successBoleto && selectedNums.length > 0) {
      await apiFetch('/reservas', {
        method: 'DELETE',
        body: JSON.stringify({ horarioId, asientosNumeros: selectedNums }),
      }).catch(() => {});
    }
    onClose();
  };

  const handleConfirmarCompraSimulada = async () => {
    if (selectedNums.length === 0) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        idBoleto: number;
        rutaInfo: string;
        fechaViaje: string;
        cantidadAsientos: number;
        monto: number;
      }>('/boletos', {
        method: 'POST',
        body: JSON.stringify({
          horarioId,
          asientosNumeros: selectedNums,
          idempotencyKey: crypto.randomUUID(),
          contexto: buildPurchaseContext(),
        }),
      });
      setSuccessBoleto(res);
      toast.success('Compra de demostración confirmada. Pase QR emitido.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al emitir el boleto');
    } finally {
      setSubmitting(false);
    }
  };

  const totalEstimado = (horario?.precio ?? 0) * selectedNums.length;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="asientos-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        void handleClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) void handleClose();
      }}
      className="rounded-2xl border border-surface-200 bg-white p-0 max-w-3xl w-[calc(100%-2rem)] shadow-2xl max-h-[92vh] overflow-y-auto backdrop:bg-surface-950/60"
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-3 border-b border-surface-200 pb-4 mb-5">
          <div>
            <h2 id="asientos-dialog-title" className="text-xl font-bold text-surface-900">
              {successBoleto
                ? 'Boleto emitido'
                : step === 'PAGO'
                  ? 'Confirmar compra de demostración'
                  : 'Selección de asientos'}
            </h2>
            {horario && (
              <p className="text-xs text-surface-600 mt-1 flex flex-wrap items-center gap-2 tabular-nums">
                <span>
                  {horario.origenNombre} → {horario.destinoNombre} · {formatTripDateShort(horario.fecha)} {horario.horaSalida}
                </span>
                <span className={`inline-flex items-center gap-1 font-semibold ${sseConnected ? 'text-success-700' : 'text-surface-600'}`}>
                  <Radio className="w-3 h-3" aria-hidden="true" />
                  {sseConnected ? 'Tiempo real' : 'Sincronizando'}
                </span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleClose()}
            aria-label="Cerrar selección de asientos"
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-surface-600 hover:bg-surface-100 transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {successBoleto ? (
          <div className="text-center space-y-5 py-4">
            <CheckCircle2 className="w-11 h-11 text-success-700 mx-auto" aria-hidden="true" />
            <div>
              <h3 className="text-xl font-bold text-surface-900 tabular-nums">
                Boleto #{successBoleto.idBoleto} confirmado
              </h3>
              <p className="text-sm text-surface-600 mt-1">
                Consulta tu código QR, boleto en PDF y billetera móvil en la sección Mis boletos.
              </p>
            </div>
            <div className="bg-surface-50 rounded-xl p-5 border border-surface-200 text-left space-y-2 text-sm max-w-md mx-auto">
              <div className="flex justify-between gap-2">
                <span className="text-surface-600">Ruta</span>
                <strong className="text-surface-900">{successBoleto.rutaInfo}</strong>
              </div>
              <div className="flex justify-between gap-2 tabular-nums">
                <span className="text-surface-600">Fecha</span>
                <strong className="text-surface-900">{formatTripDateShort(successBoleto.fechaViaje)}</strong>
              </div>
              <div className="flex justify-between gap-2 tabular-nums">
                <span className="text-surface-600">Asientos</span>
                <strong className="text-surface-900">{successBoleto.cantidadAsientos}</strong>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-surface-200 tabular-nums">
                <span className="font-semibold text-surface-900">Total simulado</span>
                <strong className="text-success-700 text-lg">{formatCurrencyEC(successBoleto.monto)}</strong>
              </div>
            </div>
            <button type="button" onClick={onClose} className="gb-btn-primary px-6">
              Cerrar
            </button>
          </div>
        ) : step === 'PAGO' ? (
          <div className="space-y-5 max-w-md mx-auto py-2">
            <div className="bg-surface-50 rounded-xl p-5 border border-surface-200 space-y-2 text-sm">
              <div className="flex justify-between gap-2 tabular-nums">
                <span className="text-surface-600">Asientos seleccionados</span>
                <strong className="text-surface-900">{[...selectedNums].sort((a, b) => a - b).join(', ')}</strong>
              </div>
              <div className="flex justify-between gap-2 tabular-nums">
                <span className="text-surface-600">Tarifa unitaria</span>
                <strong className="text-surface-900">{formatCurrencyEC(horario?.precio ?? 0)}</strong>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-surface-200 text-base tabular-nums">
                <span className="font-semibold text-surface-900">Total simulado</span>
                <strong className="text-brand-700 font-bold">{formatCurrencyEC(totalEstimado)}</strong>
              </div>
            </div>
            <div className="bg-warning-50 border border-warning-200 rounded-xl p-3.5 text-xs text-warning-900">
              Entorno de demostración: el cobro es simulado y no solicita datos bancarios. Al confirmar se emitirá un boleto en PDF con código QR verificable.
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setStep('SELECCION')}
                className="flex-1 gb-btn-secondary"
              >
                Volver
              </button>
              <button
                type="button"
                onClick={handleConfirmarCompraSimulada}
                disabled={submitting}
                className="flex-1 gb-btn-primary"
              >
                <Ticket className="w-4 h-4" aria-hidden="true" />
                {submitting ? 'Emitiendo...' : 'Confirmar compra'}
              </button>
            </div>
          </div>
        ) : loadingSeats ? (
          <div role="status" aria-live="polite" className="space-y-3 py-4">
            <span className="sr-only">Cargando mapa de asientos...</span>
            <div className="h-64 w-full gb-skeleton" />
          </div>
        ) : loadError ? (
          <ErrorBanner message={loadError} onRetry={loadSnapshotFallback} />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-2 bg-surface-50 p-5 rounded-xl border border-surface-200 flex flex-col items-center">
              <div className="w-48 h-8 bg-surface-800 text-white text-xs font-semibold rounded-t-xl rounded-b-md flex items-center justify-center mb-6">
                Frente del bus · Conductor
              </div>
              <div className="grid grid-cols-4 gap-3 max-w-[260px]">
                {asientos.map((a, idx) => {
                  const isMine = selectedNums.includes(a.numeroAsiento) || (a.estado === 'RESERVADO' && a.esMio);
                  const blocked = !isMine && a.estado !== 'DISPONIBLE';
                  const aisle = (idx + 1) % 4 === 2;
                  const stateLabel = isMine ? 'seleccionado por ti' : blocked ? 'ocupado' : 'disponible';
                  return (
                    <div key={a.id} className={aisle ? 'mr-4' : ''}>
                      <button
                        type="button"
                        disabled={blocked}
                        aria-pressed={isMine}
                        aria-label={`Asiento ${a.numeroAsiento}, ${stateLabel}`}
                        onClick={() => toggleSeat(a)}
                        className={`relative w-12 h-12 rounded-lg font-bold text-sm tabular-nums transition-colors flex items-center justify-center ${
                          isMine
                            ? 'bg-brand-600 text-white ring-2 ring-brand-800 ring-offset-1'
                            : blocked
                              ? 'bg-surface-200 border border-surface-300 text-surface-600 cursor-not-allowed'
                              : 'bg-white border-2 border-surface-400 hover:border-brand-600 text-surface-900'
                        }`}
                      >
                        <span>{a.numeroAsiento}</span>
                        {blocked && <X className="w-3 h-3 ml-0.5 text-surface-500" aria-hidden="true" />}
                        {isMine && <Check className="w-3 h-3 ml-0.5" aria-hidden="true" />}
                        {isMine && a.tiempoRestanteSegundos !== null && (
                          <span className="absolute -top-2 -right-2 bg-danger-600 text-white text-[10px] font-bold px-1.5 rounded-full tabular-nums">
                            {Math.floor(a.tiempoRestanteSegundos / 60)}:{String(a.tiempoRestanteSegundos % 60).padStart(2, '0')}
                          </span>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-4 text-xs font-medium text-surface-700">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded border-2 border-surface-400 bg-white inline-block" aria-hidden="true" />
                  Libre
                </span>
                <span className="inline-flex items-center gap-1.5 text-brand-800">
                  <span className="w-4 h-4 rounded bg-brand-600 text-white inline-flex items-center justify-center" aria-hidden="true">
                    <Check className="w-3 h-3" />
                  </span>
                  Tuyo
                </span>
                <span className="inline-flex items-center gap-1.5 text-surface-700">
                  <span className="w-4 h-4 rounded bg-surface-200 border border-surface-300 text-surface-600 inline-flex items-center justify-center" aria-hidden="true">
                    <X className="w-3 h-3" />
                  </span>
                  Ocupado
                </span>
              </div>
            </div>

            <div className="flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <h3 className="font-bold text-surface-900">Resumen</h3>
                <div className="text-sm text-surface-700 tabular-nums">
                  Asientos: <strong>{selectedNums.length > 0 ? [...selectedNums].sort((a, b) => a - b).join(', ') : 'Ninguno'}</strong>
                </div>
                <div className="text-lg font-black text-brand-700 tabular-nums">
                  Total: {formatCurrencyEC(totalEstimado)}
                </div>
                <p className="text-xs text-surface-600">Máximo 4 asientos por compra.</p>
              </div>
              <button
                type="button"
                disabled={selectedNums.length === 0}
                onClick={() => setStep('PAGO')}
                className="w-full gb-btn-primary"
              >
                <ShoppingCart className="w-4 h-4" aria-hidden="true" />
                Continuar ({selectedNums.length})
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
};
