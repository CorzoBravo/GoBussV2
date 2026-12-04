import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserQRCodeReader } from '@zxing/browser';
import {
  Camera,
  CheckCircle2,
  CloudOff,
  Download,
  RefreshCw,
  ScanLine,
  Users,
  Wifi,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import {
  offlineDb,
  saveManifestOffline,
  verifyTicketOffline,
  type OfflineManifest,
} from '../../services/offline-db';
import { EmptyState, ErrorBanner, PageHeader } from '../../components/PageState';
import { formatTripDateShort } from '../../utils/format';

interface HorarioConductor {
  idHorario: number;
  fecha: string;
  horaSalida: string;
  cooperativaNombre: string;
  unidadNumero: number;
  unidadPlaca: string;
  origenNombre: string;
  destinoNombre: string;
  pasajerosConfirmados: number;
  pasajerosAbordados: number;
}

interface ScanFeedback {
  ok: boolean;
  resultado: string;
  message: string;
  pasajero?: string;
  asientos?: number[];
  offlineMode?: boolean;
}

export const ConductorDashboard = () => {
  const [horarios, setHorarios] = useState<HorarioConductor[]>([]);
  const [loadingHorarios, setLoadingHorarios] = useState(true);
  const [horariosError, setHorariosError] = useState<string | null>(null);
  const [selectedHorario, setSelectedHorario] = useState<number | null>(null);
  const [manifest, setManifest] = useState<OfflineManifest | null>(null);
  const [online, setOnline] = useState<boolean>(navigator.onLine);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [scanningCamera, setScanningCamera] = useState(false);
  const [manualToken, setManualToken] = useState('');
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);

  const refreshPending = useCallback(async () => {
    const cnt = await offlineDb.pendingScans.count();
    setPendingCount(cnt);
  }, []);

  const loadHorarios = useCallback(async () => {
    setLoadingHorarios(true);
    setHorariosError(null);
    try {
      const data = await apiFetch<HorarioConductor[]>('/abordaje/mis-horarios');
      setHorarios(data);
      if (data.length > 0) {
        setSelectedHorario((prev) => prev ?? data[0].idHorario);
      }
    } catch (err) {
      const msg =
        err instanceof Error && navigator.onLine
          ? err.message
          : 'Sin conexión: puedes verificar boletos con manifiestos guardados localmente.';
      setHorariosError(msg);
      if (!navigator.onLine) {
        toast.info('Modo sin conexión activo. Usa los manifiestos descargados.');
      }
    } finally {
      setLoadingHorarios(false);
    }
  }, []);

  useEffect(() => {
    void loadHorarios();
    void refreshPending();

    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      controlsRef.current?.stop();
    };
  }, [loadHorarios, refreshPending]);

  useEffect(() => {
    if (!selectedHorario) return;
    offlineDb.manifests.get(selectedHorario).then((m) => setManifest(m || null));
  }, [selectedHorario]);

  const descargarManifiesto = async (horarioId: number) => {
    try {
      const m = await apiFetch<OfflineManifest>(`/abordaje/horarios/${horarioId}/manifiesto`);
      await saveManifestOffline(m);
      setManifest(m);
      toast.success(`Manifiesto #${horarioId} guardado sin conexión (${m.boletos.length} boletos)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo descargar el manifiesto');
    }
  };

  const procesarQrToken = async (token: string) => {
    if (!selectedHorario || !token.trim()) return;
    const clean = token.trim();

    if (navigator.onLine) {
      try {
        const res = await apiFetch<ScanFeedback>('/abordaje/verificar', {
          method: 'POST',
          body: JSON.stringify({ qrToken: clean, horarioId: selectedHorario, modo: 'ONLINE' }),
        });
        setFeedback(res);
        toast.success(res.message);
        await descargarManifiesto(selectedHorario).catch(() => {});
        await loadHorarios();
        return;
      } catch (err) {
        const e = err as Error & { status?: number; data?: ScanFeedback };
        if (e.status && e.status >= 400 && e.status < 500) {
          setFeedback(e.data || { ok: false, resultado: 'RECHAZADO', message: e.message });
          toast.error(e.message);
          return;
        }
      }
    }

    const offlineRes = await verifyTicketOffline(clean, selectedHorario);
    setFeedback(offlineRes);
    await refreshPending();
    if (offlineRes.ok) toast.success(offlineRes.message);
    else toast.error(offlineRes.message);
  };

  const sincronizarPendientes = async () => {
    const pendientes = await offlineDb.pendingScans.toArray();
    if (pendientes.length === 0) return;

    try {
      await apiFetch('/abordaje/sincronizar', {
        method: 'POST',
        body: JSON.stringify({
          eventos: pendientes.map((p) => ({
            qrToken: p.qrToken,
            horarioId: p.horarioId,
            scannedAt: p.scannedAt,
          })),
        }),
      });
      await offlineDb.pendingScans.clear();
      await refreshPending();
      toast.success(`${pendientes.length} abordaje(s) sincronizados con el servidor`);
      if (selectedHorario) await descargarManifiesto(selectedHorario);
    } catch {
      toast.error('No se pudo sincronizar todavía');
    }
  };

  const startCamera = async () => {
    if (!videoRef.current) return;
    setScanningCamera(true);
    try {
      const reader = new BrowserQRCodeReader();
      controlsRef.current = await reader.decodeFromVideoDevice(undefined, videoRef.current, (result) => {
        if (result) {
          controlsRef.current?.stop();
          setScanningCamera(false);
          void procesarQrToken(result.getText());
        }
      });
    } catch {
      setScanningCamera(false);
      toast.error('No se pudo acceder a la cámara. Usa la entrada manual o lector USB.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Control de abordaje"
        subtitle="Verificación criptográfica de pases QR con soporte en línea y sin conexión."
        actions={
          <>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                online
                  ? 'bg-success-50 text-success-800 border border-success-200'
                  : 'bg-warning-100 text-warning-900 border border-warning-300'
              }`}
            >
              {online ? (
                <>
                  <Wifi className="w-3.5 h-3.5" aria-hidden="true" /> En línea
                </>
              ) : (
                <>
                  <CloudOff className="w-3.5 h-3.5" aria-hidden="true" /> Sin conexión
                </>
              )}
            </span>
            {pendingCount > 0 && (
              <button type="button" onClick={sincronizarPendientes} className="gb-btn-primary text-xs tabular-nums">
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Sincronizar ({pendingCount})
              </button>
            )}
          </>
        }
      />

      {horariosError && <ErrorBanner message={horariosError} onRetry={loadHorarios} />}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section aria-label="Salidas asignadas" className="gb-panel p-5 space-y-3">
          <h2 className="font-bold text-surface-900 flex items-center gap-2">
            <Users className="w-4 h-4 text-brand-700" aria-hidden="true" />
            Salidas asignadas
          </h2>

          {loadingHorarios ? (
            <div role="status" aria-live="polite" className="space-y-2.5">
              <span className="sr-only">Cargando salidas asignadas...</span>
              {[1, 2].map((i) => (
                <div key={i} className="h-20 w-full gb-skeleton" />
              ))}
            </div>
          ) : horarios.length === 0 ? (
            <EmptyState
              title="No hay viajes asignados"
              description="Cuando la cooperativa te asigne una salida aparecerá aquí."
            />
          ) : (
            <div className="space-y-2.5">
              {horarios.map((h) => {
                const selected = selectedHorario === h.idHorario;
                return (
                  <button
                    key={h.idHorario}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedHorario(h.idHorario)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-colors ${
                      selected
                        ? 'border-brand-600 bg-brand-50'
                        : 'border-surface-200 bg-white hover:border-brand-400'
                    }`}
                  >
                    <div className="font-bold text-sm text-surface-900">
                      {h.origenNombre} → {h.destinoNombre}
                    </div>
                    <div className="text-xs text-surface-700 tabular-nums mt-0.5">
                      {formatTripDateShort(h.fecha)} · {h.horaSalida} · Bus #{h.unidadNumero}
                    </div>
                    <div className="text-xs text-brand-800 font-semibold mt-1 tabular-nums">
                      Abordados: {h.pasajerosAbordados} / {h.pasajerosConfirmados}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {selectedHorario && (
            <button
              type="button"
              onClick={() => void descargarManifiesto(selectedHorario)}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-surface-900 hover:bg-surface-800 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Preparar viaje sin conexión
            </button>
          )}
        </section>

        <section aria-label="Escáner de boletos" className="lg:col-span-2 gb-panel p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold text-lg text-surface-900 flex items-center gap-2">
              <ScanLine className="w-5 h-5 text-brand-700" aria-hidden="true" />
              Escáner de boletos QR
            </h2>
            {!scanningCamera ? (
              <button
                type="button"
                disabled={!selectedHorario}
                onClick={startCamera}
                className="gb-btn-primary min-h-[44px]"
              >
                <Camera className="w-4 h-4" aria-hidden="true" />
                Activar cámara
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  controlsRef.current?.stop();
                  setScanningCamera(false);
                }}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-danger-600 hover:bg-danger-700 text-white text-sm font-semibold transition-colors"
              >
                Detener cámara
              </button>
            )}
          </div>

          {scanningCamera && (
            <video ref={videoRef} className="w-full max-h-64 rounded-xl bg-black object-cover" />
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void procesarQrToken(manualToken);
              setManualToken('');
            }}
            className="space-y-2"
          >
            <label htmlFor="conductor-manual-token" className="gb-label">
              Código QR o lectura con escáner USB
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="conductor-manual-token"
                name="manualToken"
                type="text"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                placeholder="Pega o escanea el código GB1..."
                className="gb-input font-mono text-xs flex-1"
              />
              <button
                type="submit"
                disabled={!selectedHorario || !manualToken.trim()}
                className="gb-btn-primary min-h-[44px] px-5 shrink-0"
              >
                Verificar boleto
              </button>
            </div>
          </form>

          {feedback && (
            <div
              role="status"
              aria-live="assertive"
              className={`p-5 rounded-xl border-2 flex items-start gap-3.5 ${
                feedback.ok
                  ? 'bg-success-50 border-success-400 text-success-950'
                  : 'bg-danger-50 border-danger-400 text-danger-950'
              }`}
            >
              {feedback.ok ? (
                <CheckCircle2 className="w-7 h-7 text-success-700 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <XCircle className="w-7 h-7 text-danger-700 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="space-y-1">
                <div className="text-base font-black tracking-tight">
                  {feedback.resultado} · {feedback.offlineMode ? 'Sin conexión' : 'En línea'}
                </div>
                <div className="text-sm font-medium">{feedback.message}</div>
                {feedback.asientos && (
                  <div className="text-sm font-bold tabular-nums pt-0.5">
                    Asientos: {feedback.asientos.join(', ')}
                  </div>
                )}
              </div>
            </div>
          )}

          {manifest && (
            <div className="space-y-2.5 pt-3 border-t border-surface-200">
              <h3 className="text-xs font-semibold text-surface-700 tabular-nums">
                Manifiesto descargado ({manifest.boletos.length} boletos)
              </h3>
              <ul className="max-h-56 overflow-y-auto divide-y divide-surface-200 border border-surface-200 rounded-xl">
                {manifest.boletos.map((b) => (
                  <li
                    key={b.idBoleto}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs p-3 bg-white tabular-nums"
                  >
                    <div>
                      <strong className="text-surface-900">{b.pasajeroNombre}</strong>{' '}
                      <span className="text-surface-600">({b.pasajeroCedula})</span> · Asientos{' '}
                      <strong>{b.asientos.join(', ')}</strong>
                    </div>
                    <span className="font-semibold text-surface-800">{b.estado}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
