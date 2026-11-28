import { useEffect, useState } from 'react';
import { CheckCircle2, ShoppingCart, Ticket, X, Radio } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import { useAuth } from '../../context/AuthProvider';

interface Asiento {
  id: number;
  numeroAsiento: number;
  estado: 'DISPONIBLE' | 'RESERVADO' | 'OCUPADO' | 'ABORDADO';
  holderId: string | null;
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
  const { user } = useAuth();
  const [asientos, setAsientos] = useState<Asiento[]>([]);
  const [horario, setHorario] = useState<HorarioDetalle | null>(null);
  const [selectedNums, setSelectedNums] = useState<number[]>([]);
  const [step, setStep] = useState<'SELECCION' | 'PAGO'>('SELECCION');
  const [submitting, setSubmitting] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);
  const [successBoleto, setSuccessBoleto] = useState<{
    idBoleto: number;
    rutaInfo: string;
    fechaViaje: string;
    cantidadAsientos: number;
    monto: number;
  } | null>(null);

  useEffect(() => {
    if (!isOpen || !horarioId) return;
    setSelectedNums([]);
    setSuccessBoleto(null);
    setStep('SELECCION');

    apiFetch<HorarioDetalle>(`/horarios/${horarioId}`).then(setHorario).catch(() => {});

    const base = import.meta.env.VITE_API_URL || '/api';
    const es = new EventSource(`${base}/horarios/${horarioId}/asientos/stream`, { withCredentials: true });
    es.addEventListener('snapshot', (e) => {
      setSseConnected(true);
      setAsientos(JSON.parse(e.data));
    });
    es.addEventListener('seat_update', (e) => {
      const payload = JSON.parse(e.data) as { asientos: Asiento[] };
      setAsientos(payload.asientos);
    });
    es.onerror = () => {
      setSseConnected(false);
      apiFetch<Asiento[]>(`/horarios/${horarioId}/asientos`).then(setAsientos).catch(() => {});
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
    const isMine = selectedNums.includes(seat.numeroAsiento) || (seat.estado === 'RESERVADO' && seat.holderId === user?.id);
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
    if (selectedNums.length >= 5) {
      toast.info('Máximo 5 asientos por compra');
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
        }),
      });
      setSuccessBoleto(res);
      toast.success('Compra simulada confirmada. QR Ed25519 generado.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al emitir el boleto');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-3xl w-full p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-surface-200 pb-4 mb-5">
          <div>
            <h2 className="text-xl font-black text-surface-900">
              {successBoleto ? '¡Boleto Emitido!' : step === 'PAGO' ? 'Confirmar Compra Simulada' : 'Selección de Asientos'}
            </h2>
            {horario && (
              <p className="text-xs text-surface-500 mt-0.5 flex items-center gap-2">
                <span>{horario.origenNombre} → {horario.destinoNombre} · {horario.fecha} {horario.horaSalida}</span>
                <span className={`inline-flex items-center gap-1 font-semibold ${sseConnected ? 'text-success-600' : 'text-surface-400'}`}>
                  <Radio className="w-3 h-3" /> {sseConnected ? 'Tiempo real (SSE)' : 'Sincronizando'}
                </span>
              </p>
            )}
          </div>
          <button onClick={handleClose} className="p-2 rounded-xl hover:bg-surface-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        {successBoleto ? (
          <div className="text-center space-y-5 py-4">
            <div className="w-16 h-16 bg-success-100 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-9 h-9 text-success-600" />
            </div>
            <div>
              <h3 className="text-2xl font-bold text-surface-900">Boleto #{successBoleto.idBoleto} Confirmado</h3>
              <p className="text-sm text-surface-500">Consulta tu QR, PDF Typst y Wallet en la sección Mis Boletos.</p>
            </div>
            <div className="bg-surface-50 rounded-2xl p-5 border border-surface-200 text-left space-y-2 text-sm max-w-md mx-auto">
              <div className="flex justify-between"><span className="text-surface-500">Ruta</span><strong>{successBoleto.rutaInfo}</strong></div>
              <div className="flex justify-between"><span className="text-surface-500">Fecha</span><strong>{successBoleto.fechaViaje}</strong></div>
              <div className="flex justify-between"><span className="text-surface-500">Asientos</span><strong>{successBoleto.cantidadAsientos}</strong></div>
              <div className="flex justify-between pt-2 border-t border-surface-200"><span className="font-bold">Total simulado</span><strong className="text-success-600 text-lg">${successBoleto.monto.toFixed(2)}</strong></div>
            </div>
            <button onClick={onClose} className="px-6 py-3 rounded-xl bg-brand-600 text-white font-bold text-sm">
              Cerrar
            </button>
          </div>
        ) : step === 'PAGO' ? (
          <div className="space-y-5 max-w-md mx-auto py-3">
            <div className="bg-surface-50 rounded-2xl p-5 border border-surface-200 space-y-2 text-sm">
              <div className="flex justify-between"><span>Asientos seleccionados</span><strong>{selectedNums.sort((a, b) => a - b).join(', ')}</strong></div>
              <div className="flex justify-between"><span>Tarifa unitaria</span><strong>${(horario?.precio ?? 0).toFixed(2)}</strong></div>
              <div className="flex justify-between pt-2 border-t border-surface-200 text-base">
                <span className="font-bold">Total simulado</span>
                <strong className="text-brand-700 font-black">${((horario?.precio ?? 0) * selectedNums.length).toFixed(2)}</strong>
              </div>
            </div>
            <div className="bg-warning-50 border border-warning-200 rounded-xl p-3.5 text-xs text-warning-800">
              Modo piloto: el cobro es simulado y no solicita datos bancarios. Al confirmar se firmará un QR Ed25519 único y se encolará el envío del PDF Typst vía Brevo.
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setStep('SELECCION')}
                className="flex-1 py-2.5 rounded-xl border border-surface-300 font-semibold text-sm"
              >
                Volver
              </button>
              <button
                onClick={handleConfirmarCompraSimulada}
                disabled={submitting}
                className="flex-1 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm flex items-center justify-center gap-2"
              >
                <Ticket className="w-4 h-4" />
                {submitting ? 'Emitiendo...' : 'Confirmar Compra Simulada'}
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-2 bg-surface-50 p-5 rounded-2xl border border-surface-200 flex flex-col items-center">
              <div className="w-44 h-8 bg-surface-800 text-white text-[10px] font-bold uppercase tracking-widest rounded-t-2xl rounded-b-lg flex items-center justify-center mb-6">
                Conductor
              </div>
              <div className="grid grid-cols-4 gap-3 max-w-[260px]">
                {asientos.map((a, idx) => {
                  const isMine = selectedNums.includes(a.numeroAsiento) || (a.estado === 'RESERVADO' && a.holderId === user?.id);
                  const blocked = !isMine && a.estado !== 'DISPONIBLE';
                  const aisle = (idx + 1) % 4 === 2;
                  return (
                    <div key={a.id} className={aisle ? 'mr-4' : ''}>
                      <button
                        disabled={blocked}
                        onClick={() => toggleSeat(a)}
                        className={`relative w-12 h-12 rounded-xl font-bold text-sm transition ${
                          isMine
                            ? 'bg-brand-600 text-white shadow-md scale-105'
                            : blocked
                              ? 'bg-surface-200 text-surface-400 cursor-not-allowed'
                              : 'bg-white border-2 border-surface-200 hover:border-brand-500 text-surface-700'
                        }`}
                      >
                        {a.numeroAsiento}
                        {isMine && a.tiempoRestanteSegundos !== null && (
                          <span className="absolute -top-2 -right-2 bg-danger-500 text-white text-[9px] px-1 rounded-full">
                            {Math.floor(a.tiempoRestanteSegundos / 60)}:{String(a.tiempoRestanteSegundos % 60).padStart(2, '0')}
                          </span>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="mt-6 flex gap-4 text-[11px] font-semibold text-surface-600">
                <span>⬜ Libre</span>
                <span className="text-brand-600">🟦 Tuyo</span>
                <span className="text-surface-400">⬛ Ocupado/Reservado</span>
              </div>
            </div>

            <div className="flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <h3 className="font-bold text-surface-900">Resumen</h3>
                <div className="text-sm text-surface-600">
                  Asientos: <strong>{selectedNums.length > 0 ? selectedNums.join(', ') : 'Ninguno'}</strong>
                </div>
                <div className="text-lg font-black text-brand-700">
                  Total: ${((horario?.precio ?? 0) * selectedNums.length).toFixed(2)}
                </div>
              </div>
              <button
                disabled={selectedNums.length === 0}
                onClick={() => setStep('PAGO')}
                className="w-full py-3 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white font-bold text-sm flex items-center justify-center gap-2"
              >
                <ShoppingCart className="w-4 h-4" />
                Continuar ({selectedNums.length})
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
