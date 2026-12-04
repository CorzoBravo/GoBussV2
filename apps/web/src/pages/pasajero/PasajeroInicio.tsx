import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CloudSun,
  Compass,
  LocateFixed,
  RefreshCw,
  Repeat,
  TrendingUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, getLocalTodayIso } from '../../services/api';
import { useAuth } from '../../context/AuthProvider';
import { isGeolocationGranted, requestPreciseLocation, type GeoCoords } from '../../services/geo';
import { EmptyState, ErrorBanner, PageHeader } from '../../components/PageState';
import { AsientosModal } from '../boletos/AsientosModal';
import { formatCurrencyEC, formatDayMonth, formatTripDateShort } from '../../utils/format';

interface PasajeroInicioData {
  ubicacion: {
    fuente: 'GPS' | 'IP' | 'HISTORIAL' | 'NINGUNA';
    pais: string | null;
    ciudadIp: string | null;
    ciudadCercana: { id: number; nombre: string; distanciaKm: number } | null;
  };
  salenHoy: Array<{
    idHorario: number;
    fecha: string;
    horaSalida: string;
    destino: { id: number; nombre: string };
    cooperativaNombre: string;
    precio: number;
    asientosDisponibles: number;
  }>;
  rutasPopulares: Array<{
    origen: { id: number; nombre: string };
    destino: { id: number; nombre: string };
    precioDesde: number;
    boletos: number;
  }>;
  viajesFrecuentes: Array<{
    origen: { id: number; nombre: string };
    destino: { id: number; nombre: string };
    viajes: number;
    ultimoViaje: string;
  }>;
  alertas: Array<{
    tipo: 'FERIADO' | 'ALTA_DEMANDA';
    titulo: string;
    detalle: string;
    fecha: string;
    idHorario?: number;
  }>;
  climaDestino: {
    ciudadId: number;
    nombre: string;
    motivo: 'PROXIMO_VIAJE' | 'RUTA_FRECUENTE' | 'RUTA_POPULAR';
  } | null;
}

interface ClimaResponse {
  ciudad: { id: number; nombre: string };
  dias: Array<{
    fecha: string;
    max: number;
    min: number;
    probLluvia: number | null;
    codigo: number;
    descripcion: string;
  }>;
}

const MOTIVO_CLIMA_LABEL: Record<'PROXIMO_VIAJE' | 'RUTA_FRECUENTE' | 'RUTA_POPULAR', string> = {
  PROXIMO_VIAJE: 'Tu próximo viaje',
  RUTA_FRECUENTE: 'Tu ruta frecuente',
  RUTA_POPULAR: 'Ruta popular',
};

function formatDayMonthSlash(isoDay: string): string {
  const parts = isoDay.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : isoDay;
}

export const PasajeroInicio = () => {
  const { user } = useAuth();
  const today = getLocalTodayIso();
  const [data, setData] = useState<PasajeroInicioData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  const [clima, setClima] = useState<ClimaResponse | null>(null);
  const [climaError, setClimaError] = useState(false);
  const [climaLoading, setClimaLoading] = useState(false);

  const [selectedHorario, setSelectedHorario] = useState<number | null>(null);

  const loadInicio = useCallback(async (coords?: GeoCoords | null) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = coords
        ? `?lat=${encodeURIComponent(String(coords.latitud))}&lng=${encodeURIComponent(String(coords.longitud))}`
        : '';
      const res = await apiFetch<PasajeroInicioData>(`/pasajero/inicio${qs}`);
      setData(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No pudimos cargar tu resumen de viajes.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const granted = await isGeolocationGranted();
      const coords = granted ? await requestPreciseLocation() : null;
      if (active) {
        await loadInicio(coords);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadInicio]);

  const climaCiudadId = data?.climaDestino?.ciudadId ?? null;
  useEffect(() => {
    if (!climaCiudadId) {
      setClima(null);
      setClimaError(false);
      return;
    }
    let active = true;
    setClimaLoading(true);
    setClimaError(false);
    apiFetch<ClimaResponse>(`/clima?ciudadId=${encodeURIComponent(String(climaCiudadId))}`)
      .then((res) => {
        if (active) setClima(res);
      })
      .catch(() => {
        if (active) {
          setClima(null);
          setClimaError(true);
        }
      })
      .finally(() => {
        if (active) setClimaLoading(false);
      });
    return () => {
      active = false;
    };
  }, [climaCiudadId]);

  const handleRequestGps = async () => {
    setLocating(true);
    const coords = await requestPreciseLocation();
    setLocating(false);
    if (!coords) {
      toast.info('No pudimos acceder a tu ubicación precisa. Seguimos usando tu conexión.');
      return;
    }
    await loadInicio(coords);
  };

  const ubicacionLabel = (() => {
    const u = data?.ubicacion;
    if (!u || u.fuente === 'NINGUNA' || !u.ciudadCercana) {
      return 'No pudimos detectar tu ciudad';
    }
    if (u.fuente === 'GPS') {
      return `Cerca de ${u.ciudadCercana.nombre} · ubicación precisa (GPS)`;
    }
    if (u.fuente === 'HISTORIAL') {
      return `Cerca de ${u.ciudadCercana.nombre} · según tus viajes`;
    }
    return `Cerca de ${u.ciudadCercana.nombre} · según tu conexión`;
  })();

  const cityName = data?.ubicacion.ciudadCercana?.nombre;
  const firstName = user?.name?.trim().split(/\s+/)[0] || 'pasajero';

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        title={`Hola, ${firstName}`}
        subtitle={loading && !data ? 'Detectando salidas cercanas...' : ubicacionLabel}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {data?.ubicacion.fuente !== 'GPS' && (
              <button
                type="button"
                onClick={() => void handleRequestGps()}
                disabled={locating || loading}
                className="gb-btn-secondary text-xs"
              >
                <LocateFixed className="w-3.5 h-3.5" aria-hidden="true" />
                {locating ? 'Ubicando...' : 'Usar mi ubicación precisa'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadInicio()}
              disabled={loading}
              className="gb-btn-secondary text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
              Actualizar
            </button>
          </div>
        }
      />

      <p className="text-xs text-surface-600 -mt-3">
        Solo usamos tu ubicación para sugerirte salidas cercanas.
      </p>

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={() => void loadInicio()} />}

      {loading && !data ? (
        <div role="status" aria-live="polite" className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <span className="sr-only">Cargando recomendaciones de viaje...</span>
          {[1, 2, 3].map((i) => (
            <div key={i} className="gb-panel p-5 space-y-3">
              <div className="h-4 w-40 gb-skeleton" />
              <div className="h-14 w-full gb-skeleton" />
              <div className="h-14 w-full gb-skeleton" />
            </div>
          ))}
        </div>
      ) : (
        data && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6 min-w-0">
              {/* Salen hoy desde tu ciudad */}
              <section className="gb-panel p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-bold text-surface-900 flex items-center gap-2">
                      <Compass className="w-4 h-4 text-brand-700" aria-hidden="true" />
                      {cityName ? `Salen hoy desde ${cityName}` : 'Salen hoy'}
                    </h2>
                    <p className="text-xs text-surface-600">
                      Próximas salidas disponibles antes de cerrar despacho.
                    </p>
                  </div>
                  <Link
                    to="/dashboard/boletos"
                    className="text-xs font-semibold text-brand-700 hover:underline inline-flex items-center gap-1"
                  >
                    Ver todas las rutas
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>

                {data.salenHoy.length === 0 ? (
                  <div className="space-y-3">
                    <EmptyState
                      title="No hay más salidas por hoy desde tu ciudad"
                      description="Puedes buscar viajes para mañana o desde otra ciudad de origen."
                    />
                    <div className="text-center">
                      <Link to="/dashboard/boletos" className="gb-btn-secondary text-xs">
                        Buscar rutas disponibles
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-surface-200">
                    {data.salenHoy.map((s) => (
                      <div
                        key={s.idHorario}
                        className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 text-sm font-bold text-surface-900 tabular-nums">
                            <span className="px-2 py-0.5 rounded bg-brand-50 text-brand-800 border border-brand-200 text-xs">
                              {s.horaSalida}
                            </span>
                            <span className="truncate">Hacia {s.destino.nombre}</span>
                          </div>
                          <div className="text-xs text-surface-600 tabular-nums">
                            {s.cooperativaNombre} · {s.asientosDisponibles} asientos libres
                          </div>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <span className="text-base font-black text-brand-700 tabular-nums">
                            {formatCurrencyEC(s.precio)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedHorario(s.idHorario)}
                            className="gb-btn-primary text-xs py-2 px-3"
                          >
                            Elegir asientos
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Rutas populares + Repetir viaje */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <section className="gb-panel p-5 space-y-3 min-w-0">
                  <h2 className="font-bold text-surface-900 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-brand-700" aria-hidden="true" />
                    {cityName ? `Rutas populares desde ${cityName}` : 'Rutas populares'}
                  </h2>
                  {data.rutasPopulares.length === 0 ? (
                    <p className="text-sm text-surface-600">
                      Aún no hay rutas activas registradas desde esta ciudad.
                    </p>
                  ) : (
                    <ul className="divide-y divide-surface-200">
                      {data.rutasPopulares.map((r) => (
                        <li key={`${r.origen.id}-${r.destino.id}`} className="py-2.5 first:pt-0 last:pb-0">
                          <Link
                            to={`/dashboard/boletos?origenId=${r.origen.id}&destinoId=${r.destino.id}&fecha=${today}`}
                            className="flex items-center justify-between gap-2 group"
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-surface-900 group-hover:text-brand-700 truncate">
                                {r.origen.nombre} → {r.destino.nombre}
                              </div>
                              <div className="text-xs text-surface-600 tabular-nums">
                                desde {formatCurrencyEC(r.precioDesde)}
                              </div>
                            </div>
                            <ArrowRight
                              className="w-4 h-4 text-surface-500 group-hover:text-brand-700 shrink-0"
                              aria-hidden="true"
                            />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="gb-panel p-5 space-y-3 min-w-0">
                  <h2 className="font-bold text-surface-900 flex items-center gap-2">
                    <Repeat className="w-4 h-4 text-brand-700" aria-hidden="true" />
                    Repetir viaje
                  </h2>
                  {data.viajesFrecuentes.length === 0 ? (
                    <p className="text-sm text-surface-600">
                      Aquí aparecerán tus rutas frecuentes después de tu primera compra.
                    </p>
                  ) : (
                    <ul className="divide-y divide-surface-200">
                      {data.viajesFrecuentes.map((v) => (
                        <li key={`${v.origen.id}-${v.destino.id}`} className="py-2.5 first:pt-0 last:pb-0">
                          <Link
                            to={`/dashboard/boletos?origenId=${v.origen.id}&destinoId=${v.destino.id}&fecha=${today}`}
                            className="flex items-center justify-between gap-2 group"
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-surface-900 group-hover:text-brand-700 truncate">
                                {v.origen.nombre} → {v.destino.nombre}
                              </div>
                              <div className="text-xs text-surface-600 tabular-nums">
                                {v.viajes} {v.viajes === 1 ? 'viaje' : 'viajes'} · último{' '}
                                {formatDayMonthSlash(v.ultimoViaje)}
                              </div>
                            </div>
                            <ArrowRight
                              className="w-4 h-4 text-surface-500 group-hover:text-brand-700 shrink-0"
                              aria-hidden="true"
                            />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>

            {/* Columna derecha: Alertas + Clima en el destino */}
            <div className="space-y-6 min-w-0">
              <section className="gb-panel p-5 space-y-3">
                <h2 className="font-bold text-surface-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-warning-700" aria-hidden="true" />
                  Alertas de viaje
                </h2>
                {data.alertas.length === 0 ? (
                  <p className="text-sm text-surface-600">
                    Sin alertas de feriados o alta ocupación en los próximos días.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {data.alertas.map((a, idx) => (
                      <li
                        key={`${a.tipo}-${a.fecha}-${idx}`}
                        className="rounded-lg border border-surface-200 bg-surface-50 p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                              a.tipo === 'ALTA_DEMANDA'
                                ? 'bg-warning-100 text-warning-900 border border-warning-300'
                                : 'bg-brand-50 text-brand-800 border border-brand-200'
                            }`}
                          >
                            {a.tipo === 'FERIADO' ? 'Feriado' : 'Alta demanda'}
                          </span>
                          <span className="text-xs text-surface-600 inline-flex items-center gap-1 tabular-nums">
                            <Calendar className="w-3 h-3" aria-hidden="true" />
                            {formatDayMonth(a.fecha)}
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-surface-900">{a.titulo}</div>
                        <p className="text-xs text-surface-600">{a.detalle}</p>
                        {a.idHorario && (
                          <button
                            type="button"
                            onClick={() => setSelectedHorario(a.idHorario!)}
                            className="gb-btn-secondary text-xs py-1.5 px-2.5 mt-1"
                          >
                            Elegir asientos
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="gb-panel p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-bold text-surface-900 flex items-center gap-2">
                      <CloudSun className="w-4 h-4 text-brand-700" aria-hidden="true" />
                      {data.climaDestino ? `Clima en ${data.climaDestino.nombre}` : 'Clima en el destino'}
                    </h2>
                    {data.climaDestino && (
                      <p className="text-xs text-surface-600">
                        {MOTIVO_CLIMA_LABEL[data.climaDestino.motivo]}
                      </p>
                    )}
                  </div>
                </div>

                {!data.climaDestino ? (
                  <p className="text-sm text-surface-600">
                    Elige una ruta o compra un boleto para ver el pronóstico del destino.
                  </p>
                ) : climaLoading ? (
                  <div className="space-y-2" role="status" aria-live="polite">
                    <span className="sr-only">Cargando clima del destino...</span>
                    <div className="h-9 w-full gb-skeleton" />
                    <div className="h-9 w-full gb-skeleton" />
                    <div className="h-9 w-full gb-skeleton" />
                  </div>
                ) : climaError || !clima ? (
                  <p className="text-xs text-surface-600">
                    No pudimos cargar el pronóstico en este momento.
                  </p>
                ) : (
                  <ul className="divide-y divide-surface-200 tabular-nums">
                    {clima.dias.map((d) => (
                      <li key={d.fecha} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-semibold text-surface-900">{formatTripDateShort(d.fecha)}</div>
                          <div className="text-surface-600">{d.descripcion}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-bold text-surface-900">
                            {d.min}° / {d.max}°C
                          </div>
                          {d.probLluvia !== null && (
                            <div className="text-surface-600">{d.probLluvia}% lluvia</div>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        )
      )}

      {selectedHorario && (
        <AsientosModal
          isOpen={true}
          horarioId={selectedHorario}
          onClose={() => setSelectedHorario(null)}
        />
      )}
    </div>
  );
};
