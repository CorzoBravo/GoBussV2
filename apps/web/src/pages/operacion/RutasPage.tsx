import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import { useCoopRucSelector } from './UnidadesPage';
import { EmptyState, ErrorBanner, PageHeader, TableSkeleton } from '../../components/PageState';
import { formatCurrencyEC } from '../../utils/format';

export const RutasPage = () => {
  const { ruc, setRuc, coops, isAdmin } = useCoopRucSelector();
  const [ciudades, setCiudades] = useState<Array<{ id: number; nombre: string }>>([]);
  const [generales, setGenerales] = useState<Array<{ id: number; origen: { nombre: string }; destino: { nombre: string } }>>([]);
  const [finales, setFinales] = useState<Array<{ id: number; precio: number; rutaGeneral: { origen: { nombre: string }; destino: { nombre: string } } }>>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [newCity, setNewCity] = useState('');
  const [newCityLat, setNewCityLat] = useState('');
  const [newCityLng, setNewCityLng] = useState('');
  const [genForm, setGenForm] = useState({ origenId: '', destinoId: '' });
  const [finForm, setFinForm] = useState({ rutaGeneralId: '', precio: '15' });

  const loadBase = useCallback(async () => {
    try {
      const [c, g] = await Promise.all([
        apiFetch<typeof ciudades>('/rutas/ciudades'),
        apiFetch<typeof generales>('/rutas/generales'),
      ]);
      setCiudades(c);
      setGenerales(g);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No pudimos cargar las ciudades y rutas generales.');
    }
  }, []);

  const loadCoop = useCallback(async () => {
    if (!ruc) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<typeof finales>(`/rutas/cooperativas/${ruc}`);
      setFinales(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No pudimos cargar las tarifas de la cooperativa.');
    } finally {
      setLoading(false);
    }
  }, [ruc]);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  useEffect(() => {
    void loadCoop();
  }, [loadCoop]);

  const addCiudad = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: { nombre: string; latitud?: number; longitud?: number } = { nombre: newCity };
      const latTrim = newCityLat.trim();
      const lngTrim = newCityLng.trim();
      if (latTrim !== '' && lngTrim !== '') {
        const latNum = Number(latTrim);
        const lngNum = Number(lngTrim);
        if (Number.isFinite(latNum) && Number.isFinite(lngNum)) {
          payload.latitud = latNum;
          payload.longitud = lngNum;
        }
      }
      const created = await apiFetch<{ latitud?: number | null; longitud?: number | null }>(
        '/rutas/ciudades',
        { method: 'POST', body: JSON.stringify(payload) }
      );
      setNewCity('');
      setNewCityLat('');
      setNewCityLng('');
      await loadBase();
      if (created?.latitud != null && created?.longitud != null) {
        toast.success('Ciudad agregada con ubicación automática');
      } else {
        toast.success('Ciudad agregada (sin coordenadas; puedes ingresarlas manualmente)');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al crear ciudad');
    }
  };

  const addGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/rutas/generales', {
        method: 'POST',
        body: JSON.stringify({ origenId: Number(genForm.origenId), destinoId: Number(genForm.destinoId) }),
      });
      await loadBase();
      toast.success('Ruta general creada');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al crear ruta general');
    }
  };

  const addFinal = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/rutas/cooperativas/${ruc}`, {
        method: 'POST',
        body: JSON.stringify({ rutaGeneralId: Number(finForm.rutaGeneralId), precio: Number(finForm.precio) }),
      });
      await loadCoop();
      toast.success('Tarifa asignada a la cooperativa');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al asignar tarifa');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rutas y tarifas"
        subtitle="Define corredores interprovinciales y tarifas vigentes por cooperativa."
        actions={
          isAdmin && (
            <div className="min-w-[220px]">
              <label htmlFor="rutas-coop" className="gb-label">
                Cooperativa
              </label>
              <select
                id="rutas-coop"
                value={ruc}
                onChange={(e) => setRuc(e.target.value)}
                className="gb-input"
              >
                {coops.map((c) => (
                  <option key={c.ruc} value={c.ruc}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>
          )
        }
      />

      {isAdmin && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <form
            onSubmit={addCiudad}
            aria-labelledby="ciudad-form-title"
            className="gb-panel p-5 space-y-3"
          >
            <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
              <div className="flex-1">
                <label id="ciudad-form-title" htmlFor="ruta-nueva-ciudad" className="gb-label">
                  Nueva ciudad
                </label>
                <input
                  id="ruta-nueva-ciudad"
                  name="nombre"
                  type="text"
                  required
                  placeholder="Ej. Loja"
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value)}
                  className="gb-input"
                />
              </div>
              <button type="submit" className="gb-btn-secondary shrink-0">
                Crear ciudad
              </button>
            </div>
            <details className="text-xs text-surface-600">
              <summary className="cursor-pointer font-medium text-surface-700 hover:text-surface-900">
                Coordenadas manuales (opcional)
              </summary>
              <div className="mt-2 space-y-2">
                <p>Si lo dejas vacío, el sistema detecta las coordenadas en Ecuador automáticamente.</p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="ruta-ciudad-lat" className="gb-label">
                      Latitud
                    </label>
                    <input
                      id="ruta-ciudad-lat"
                      type="number"
                      step="any"
                      min="-90"
                      max="90"
                      placeholder="-3.9931"
                      value={newCityLat}
                      onChange={(e) => setNewCityLat(e.target.value)}
                      className="gb-input tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="ruta-ciudad-lng" className="gb-label">
                      Longitud
                    </label>
                    <input
                      id="ruta-ciudad-lng"
                      type="number"
                      step="any"
                      min="-180"
                      max="180"
                      placeholder="-79.2042"
                      value={newCityLng}
                      onChange={(e) => setNewCityLng(e.target.value)}
                      className="gb-input tabular-nums"
                    />
                  </div>
                </div>
              </div>
            </details>
          </form>

          <form
            onSubmit={addGeneral}
            aria-labelledby="ruta-general-form-title"
            className="gb-panel p-5 grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end"
          >
            <h2 id="ruta-general-form-title" className="sr-only">
              Crear ruta general
            </h2>
            <div>
              <label htmlFor="ruta-gen-origen" className="gb-label">
                Origen
              </label>
              <select
                id="ruta-gen-origen"
                name="origenId"
                required
                value={genForm.origenId}
                onChange={(e) => setGenForm({ ...genForm, origenId: e.target.value })}
                className="gb-input"
              >
                <option value="">Seleccionar...</option>
                {ciudades.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ruta-gen-destino" className="gb-label">
                Destino
              </label>
              <select
                id="ruta-gen-destino"
                name="destinoId"
                required
                value={genForm.destinoId}
                onChange={(e) => setGenForm({ ...genForm, destinoId: e.target.value })}
                className="gb-input"
              >
                <option value="">Seleccionar...</option>
                {ciudades.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="gb-btn-primary">
              Crear ruta
            </button>
          </form>
        </div>
      )}

      {ruc && (
        <form
          onSubmit={addFinal}
          aria-labelledby="tarifa-form-title"
          className="gb-panel p-5 grid grid-cols-1 md:grid-cols-3 gap-3 items-end"
        >
          <h2 id="tarifa-form-title" className="sr-only">
            Asignar tarifa por ruta
          </h2>
          <div>
            <label htmlFor="ruta-final-select" className="gb-label">
              Ruta general
            </label>
            <select
              id="ruta-final-select"
              name="rutaGeneralId"
              required
              value={finForm.rutaGeneralId}
              onChange={(e) => setFinForm({ ...finForm, rutaGeneralId: e.target.value })}
              className="gb-input"
            >
              <option value="">Seleccionar ruta general...</option>
              {generales.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.origen.nombre} → {g.destino.nombre}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ruta-final-precio" className="gb-label">
              Tarifa (USD)
            </label>
            <input
              id="ruta-final-precio"
              name="precio"
              required
              type="number"
              min="0.5"
              step="0.5"
              value={finForm.precio}
              onChange={(e) => setFinForm({ ...finForm, precio: e.target.value })}
              className="gb-input tabular-nums"
            />
          </div>
          <button type="submit" className="gb-btn-primary">
            Asignar tarifa
          </button>
        </form>
      )}

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={loadCoop} />}

      {loading ? (
        <TableSkeleton label="Cargando rutas y tarifas..." />
      ) : !errorMsg && finales.length === 0 ? (
        <EmptyState
          title="No hay tarifas asignadas para esta cooperativa"
          description="Selecciona una ruta general y define una tarifa en dólares."
        />
      ) : (
        <div className="gb-panel overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <caption className="sr-only">Rutas y tarifas configuradas</caption>
            <thead className="bg-surface-50 border-b border-surface-200 text-xs font-semibold text-surface-600">
              <tr>
                <th scope="col" className="p-4">
                  ID
                </th>
                <th scope="col" className="p-4">
                  Ruta
                </th>
                <th scope="col" className="p-4 text-right">
                  Tarifa
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100 tabular-nums">
              {finales.map((r) => (
                <tr key={r.id}>
                  <td className="p-4 font-mono whitespace-nowrap">#{r.id}</td>
                  <td className="p-4 font-semibold text-surface-900">
                    {r.rutaGeneral.origen.nombre} → {r.rutaGeneral.destino.nombre}
                  </td>
                  <td className="p-4 font-bold text-brand-700 text-right whitespace-nowrap">
                    {formatCurrencyEC(r.precio)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
