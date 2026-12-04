import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, Calendar, MapPin, Search } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, getLocalTodayIso } from '../../services/api';
import { AsientosModal } from './AsientosModal';
import { EmptyState, ErrorBanner, PageHeader } from '../../components/PageState';
import { formatCurrencyEC, formatTripDateShort } from '../../utils/format';

interface Ciudad {
  id: number;
  nombre: string;
}

interface HorarioDisponible {
  idHorario: number;
  fecha: string;
  horaSalida: string;
  precio: number;
  cooperativaNombre: string;
  unidad: { numero: number; placa: string };
  origen: { nombre: string };
  destino: { nombre: string };
  asientosDisponibles: number;
}

export const BoletosList = () => {
  const today = getLocalTodayIso();
  const [searchParams] = useSearchParams();
  const qOrigen = searchParams.get('origenId')?.trim() || '';
  const qDestino = searchParams.get('destinoId')?.trim() || '';
  const qFechaRaw = searchParams.get('fecha')?.trim() || '';
  const qFecha = /^\d{4}-\d{2}-\d{2}$/.test(qFechaRaw) && qFechaRaw >= today ? qFechaRaw : '';
  const hasInitialRouteParams = Boolean(qOrigen && qDestino && qOrigen !== qDestino);
  const autoSearchedRef = useRef(false);

  const [ciudades, setCiudades] = useState<Ciudad[]>([]);
  const [origenId, setOrigenId] = useState('');
  const [destinoId, setDestinoId] = useState('');
  const [fecha, setFecha] = useState(qFecha || today);
  const [horaMin, setHoraMin] = useState('');
  const [buscado, setBuscado] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [horarios, setHorarios] = useState<HorarioDisponible[]>([]);
  const [selectedHorario, setSelectedHorario] = useState<number | null>(null);

  const loadCiudades = useCallback(async () => {
    setErrorMsg(null);
    try {
      const c = await apiFetch<Ciudad[]>('/rutas/ciudades');
      setCiudades(c);
      if (hasInitialRouteParams) {
        const hasO = c.some((item) => String(item.id) === qOrigen);
        const hasD = c.some((item) => String(item.id) === qDestino);
        if (hasO && hasD) {
          setOrigenId(qOrigen);
          setDestinoId(qDestino);
          return;
        }
      }
      if (c.length >= 2) {
        setOrigenId((prev) => prev || String(c[0].id));
        setDestinoId((prev) => prev || String(c[1].id));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No pudimos cargar el catálogo de ciudades.');
    }
  }, [hasInitialRouteParams, qOrigen, qDestino]);

  useEffect(() => {
    void loadCiudades();
  }, [loadCiudades]);

  const executeSearch = useCallback(async () => {
    if (!origenId || !destinoId || !fecha) return;
    if (origenId === destinoId) {
      setErrorMsg('El origen y el destino deben ser ciudades distintas.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setBuscado(true);
    try {
      const horaQuery = horaMin ? `&horaMin=${encodeURIComponent(horaMin)}` : '';
      const res = await apiFetch<HorarioDisponible[]>(
        `/horarios/search?fecha=${encodeURIComponent(fecha)}&origenId=${encodeURIComponent(origenId)}&destinoId=${encodeURIComponent(destinoId)}${horaQuery}`
      );
      setHorarios(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al consultar las salidas disponibles.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [origenId, destinoId, fecha, horaMin]);

  useEffect(() => {
    if (
      !autoSearchedRef.current &&
      hasInitialRouteParams &&
      ciudades.length > 0 &&
      origenId &&
      destinoId &&
      fecha
    ) {
      autoSearchedRef.current = true;
      void executeSearch();
    }
  }, [hasInitialRouteParams, ciudades.length, origenId, destinoId, fecha, executeSearch]);

  const buscar = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeSearch();
  };

  const intercambiarCiudades = () => {
    if (!origenId || !destinoId) return;
    setOrigenId(destinoId);
    setDestinoId(origenId);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Comprar boletos"
        subtitle="Elige origen, destino y fecha para reservar tus asientos con pase QR."
      />

      <search>
        <form
          onSubmit={buscar}
          aria-label="Buscar salidas disponibles"
          className="gb-panel p-4 sm:p-5 grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_0.9fr_0.8fr_auto] gap-3 items-end"
        >
          <div>
            <label htmlFor="boletos-origen" className="gb-label">
              Origen
            </label>
            <select
              id="boletos-origen"
              name="origenId"
              value={origenId}
              onChange={(e) => setOrigenId(e.target.value)}
              className="gb-input"
            >
              {ciudades.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-center md:pb-0.5">
            <button
              type="button"
              onClick={intercambiarCiudades}
              aria-label="Intercambiar origen y destino"
              title="Intercambiar origen y destino"
              className="gb-btn-secondary px-2.5 min-w-[42px]"
            >
              <ArrowLeftRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div>
            <label htmlFor="boletos-destino" className="gb-label">
              Destino
            </label>
            <select
              id="boletos-destino"
              name="destinoId"
              value={destinoId}
              onChange={(e) => setDestinoId(e.target.value)}
              className="gb-input"
            >
              {ciudades.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="boletos-fecha" className="gb-label">
              Fecha de viaje
            </label>
            <input
              id="boletos-fecha"
              name="fecha"
              type="date"
              min={today}
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="gb-input tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="boletos-hora" className="gb-label">
              Hora desde (opcional)
            </label>
            <input
              id="boletos-hora"
              name="horaMin"
              type="time"
              value={horaMin}
              onChange={(e) => setHoraMin(e.target.value)}
              className="gb-input tabular-nums"
            />
          </div>

          <button type="submit" disabled={loading || ciudades.length === 0} className="gb-btn-primary px-5">
            <Search className="w-4 h-4" aria-hidden="true" />
            {loading ? 'Buscando...' : 'Buscar'}
          </button>
        </form>
      </search>

      {errorMsg && (
        <ErrorBanner
          message={errorMsg}
          onRetry={ciudades.length === 0 ? loadCiudades : executeSearch}
        />
      )}

      {loading && (
        <div role="status" aria-live="polite" className="grid gap-3">
          <span className="sr-only">Buscando salidas...</span>
          {[1, 2, 3].map((item) => (
            <div key={item} className="gb-panel p-5 flex flex-col sm:flex-row justify-between gap-4">
              <div className="space-y-2.5 flex-1">
                <div className="h-3 w-36 gb-skeleton" />
                <div className="h-5 w-56 gb-skeleton" />
                <div className="h-3 w-48 gb-skeleton" />
              </div>
              <div className="h-10 w-36 gb-skeleton" />
            </div>
          ))}
        </div>
      )}

      {!loading && !errorMsg && buscado && horarios.length === 0 && (
        <EmptyState
          title="No quedan salidas disponibles posteriores a la hora actual para esta ruta y fecha."
          description="Prueba seleccionando otra fecha o intercambiando las ciudades de origen y destino."
        />
      )}

      {!loading && !errorMsg && horarios.length > 0 && (
        <div className="grid gap-3">
          {horarios.map((h) => (
            <article
              key={h.idHorario}
              className="gb-panel p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="text-xs font-semibold text-brand-700">{h.cooperativaNombre}</div>
                <h2 className="font-bold text-surface-900 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-brand-600 shrink-0" aria-hidden="true" />
                  <span>
                    {h.origen.nombre} → {h.destino.nombre}
                  </span>
                </h2>
                <div className="text-xs text-surface-600 flex flex-wrap items-center gap-3 tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                    {formatTripDateShort(h.fecha)} · {h.horaSalida}
                  </span>
                  <span>
                    Bus #{h.unidad.numero} ({h.unidad.placa})
                  </span>
                  <span className="text-success-800 font-semibold">{h.asientosDisponibles} asientos libres</span>
                </div>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-4 border-t sm:border-t-0 border-surface-200 pt-3 sm:pt-0 shrink-0">
                <div className="text-xl font-black text-brand-700 tabular-nums">{formatCurrencyEC(h.precio)}</div>
                <button
                  type="button"
                  onClick={() => setSelectedHorario(h.idHorario)}
                  className="gb-btn-primary"
                >
                  Seleccionar asientos
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {selectedHorario && (
        <AsientosModal isOpen={true} horarioId={selectedHorario} onClose={() => setSelectedHorario(null)} />
      )}
    </div>
  );
};
