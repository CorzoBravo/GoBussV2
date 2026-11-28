import { useEffect, useRef, useState } from 'react';
import { BrowserQRCodeReader } from '@zxing/browser';
import {
  Camera,
  CheckCircle2,
  CloudOff,
  Download,
  RefreshCw,
  ScanLine,
  Users,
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
  const [selectedHorario, setSelectedHorario] = useState<number | null>(null);
  const [manifest, setManifest] = useState<OfflineManifest | null>(null);
  const [online, setOnline] = useState<boolean>(navigator.onLine);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [scanningCamera, setScanningCamera] = useState(false);
  const [manualToken, setManualToken] = useState('');
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);

  const refreshPending = async () => {
    const cnt = await offlineDb.pendingScans.count();
    setPendingCount(cnt);
  };

  const loadHorarios = async () => {
    try {
      const data = await apiFetch<HorarioConductor[]>('/abordaje/mis-horarios');
      setHorarios(data);
      if (data.length > 0 && !selectedHorario) {
        setSelectedHorario(data[0].idHorario);
      }
    } catch {
      toast.info('Sin conexión: puedes verificar boletos con manifiestos guardados localmente.');
    }
  };

  useEffect(() => {
    loadHorarios();
    refreshPending();

    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      controlsRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    if (!selectedHorario) return;
    offlineDb.manifests.get(selectedHorario).then((m) => setManifest(m || null));
  }, [selectedHorario]);

  const descargarManifiesto = async (horarioId: number) => {
    try {
      const m = await apiFetch<OfflineManifest>(`/abordaje/horarios/${horarioId}/manifiesto`);
      await saveManifestOffline(m);
      setManifest(m);
      toast.success(`Manifiesto #${horarioId} guardado offline (${m.boletos.length} boletos)`);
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
          setFeedback(
            e.data || { ok: false, resultado: 'RECHAZADO', message: e.message }
          );
          toast.error(e.message);
          return;
        }
        // Error de red real -> cae a verificación criptográfica offline Ed25519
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
          procesarQrToken(result.getText());
        }
      });
    } catch {
      setScanningCamera(false);
      toast.error('No se pudo acceder a la cámara. Usa la entrada manual o lector USB.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-2xl border border-surface-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-surface-900">Panel de Abordaje del Conductor</h1>
          <p className="text-sm text-surface-500">
            Verificación criptográfica Ed25519 online y 100% offline.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
              online ? 'bg-success-100 text-success-700' : 'bg-warning-100 text-warning-800'
            }`}
          >
            {online ? 'En línea' : <><CloudOff className="w-3.5 h-3.5" /> Modo Offline</>}
          </span>
          {pendingCount > 0 && (
            <button
              onClick={sincronizarPendientes}
              className="px-3.5 py-1.5 rounded-xl bg-brand-600 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Sincronizar ({pendingCount})
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white p-5 rounded-2xl border border-surface-200 space-y-3">
          <h2 className="font-bold text-surface-800 flex items-center gap-2">
            <Users className="w-4 h-4 text-brand-600" /> Tus Salidas Asignadas
          </h2>
          {horarios.length === 0 ? (
            <p className="text-xs text-surface-500">No hay viajes asignados o sin conexión inicial.</p>
          ) : (
            <div className="space-y-2.5">
              {horarios.map((h) => (
                <div
                  key={h.idHorario}
                  onClick={() => setSelectedHorario(h.idHorario)}
                  className={`p-3.5 rounded-xl border cursor-pointer transition ${
                    selectedHorario === h.idHorario
                      ? 'border-brand-500 bg-brand-50'
                      : 'border-surface-200 hover:border-brand-300'
                  }`}
                >
                  <div className="font-bold text-sm">{h.origenNombre} → {h.destinoNombre}</div>
                  <div className="text-xs text-surface-600">{h.fecha} · {h.horaSalida} · Bus #{h.unidadNumero}</div>
                  <div className="text-xs text-brand-700 font-semibold mt-1">
                    Abordados: {h.pasajerosAbordados} / {h.pasajerosConfirmados}
                  </div>
                </div>
              ))}
            </div>
          )}
          {selectedHorario && (
            <button
              onClick={() => descargarManifiesto(selectedHorario)}
              className="w-full py-2.5 rounded-xl bg-surface-900 text-white text-xs font-bold flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" /> Preparar viaje sin conexión
            </button>
          )}
        </div>

        <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-surface-200 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold text-lg text-surface-900 flex items-center gap-2">
              <ScanLine className="w-5 h-5 text-brand-600" /> Escáner de Boletos QR
            </h2>
            {!scanningCamera ? (
              <button
                disabled={!selectedHorario}
                onClick={startCamera}
                className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold flex items-center gap-2 disabled:opacity-40"
              >
                <Camera className="w-4 h-4" /> Activar Cámara
              </button>
            ) : (
              <button
                onClick={() => {
                  controlsRef.current?.stop();
                  setScanningCamera(false);
                }}
                className="px-4 py-2 rounded-xl bg-danger-600 text-white text-xs font-bold"
              >
                Detener Cámara
              </button>
            )}
          </div>

          {scanningCamera && (
            <video ref={videoRef} className="w-full max-h-64 rounded-2xl bg-black object-cover" />
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              procesarQrToken(manualToken);
              setManualToken('');
            }}
            className="flex gap-2"
          >
            <input
              value={manualToken}
              onChange={(e) => setManualToken(e.target.value)}
              placeholder="Pega o escanea con lector USB el token GB1..."
              className="flex-1 rounded-xl border border-surface-300 px-3.5 py-2.5 text-xs font-mono"
            />
            <button
              type="submit"
              disabled={!selectedHorario || !manualToken.trim()}
              className="px-5 py-2.5 rounded-xl bg-brand-600 text-white text-xs font-bold disabled:opacity-40"
            >
              Verificar
            </button>
          </form>

          {feedback && (
            <div
              className={`p-4 rounded-2xl border flex items-start gap-3 ${
                feedback.ok
                  ? 'bg-success-50 border-success-300 text-success-900'
                  : 'bg-danger-50 border-danger-300 text-danger-900'
              }`}
            >
              {feedback.ok ? (
                <CheckCircle2 className="w-6 h-6 text-success-600 shrink-0" />
              ) : (
                <XCircle className="w-6 h-6 text-danger-600 shrink-0" />
              )}
              <div className="text-sm">
                <div className="font-black">
                  {feedback.resultado} {feedback.offlineMode ? '(OFFLINE)' : '(ONLINE)'}
                </div>
                <div>{feedback.message}</div>
                {feedback.asientos && (
                  <div className="text-xs font-semibold mt-1">
                    Asientos: {feedback.asientos.join(', ')}
                  </div>
                )}
              </div>
            </div>
          )}

          {manifest && (
            <div className="space-y-2 pt-2 border-t border-surface-100">
              <div className="text-xs font-bold text-surface-500 uppercase">
                Manifiesto descargado ({manifest.boletos.length} boletos)
              </div>
              <div className="max-h-56 overflow-y-auto space-y-2">
                {manifest.boletos.map((b) => (
                  <div key={b.idBoleto} className="flex items-center justify-between text-xs p-2.5 bg-surface-50 rounded-xl">
                    <div>
                      <strong>{b.pasajeroNombre}</strong> ({b.pasajeroCedula}) · Asientos {b.asientos.join(', ')}
                    </div>
                    <span className="font-bold">{b.estado}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
