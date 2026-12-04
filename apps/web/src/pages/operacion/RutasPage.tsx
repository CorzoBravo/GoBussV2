import { useCallback, useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import { useCoopRucSelector } from './UnidadesPage';
import { CityMapPicker } from '../../components/CityMapPicker';
import { EmptyState, ErrorBanner, PageHeader, TableSkeleton } from '../../components/PageState';
import { formatCurrencyEC } from '../../utils/format';

interface CiudadItem {
  id: number;
  nombre: string;
  latitud?: number | null;
  longitud?: number | null;
}

export const RutasPage = () => {
  const { ruc, setRuc, coops, isAdmin } = useCoopRucSelector();
  const [ciudades, setCiudades] = useState<CiudadItem[]>([]);
  const [generales, setGenerales] = useState<Array<{ id: number; origen: { nombre: string }; destino: { nombre: string } }>>([]);
  const [finales, setFinales] = useState<Array<{ id: number; precio: number; rutaGeneral: { origen: { nombre: string }; destino: { nombre: string } } }>>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [newCity, setNewCity] = useState('');
  const [newCityLat, setNewCityLat] = useState('');
  const [newCityLng, setNewCityLng] = useState('');
  const [genForm, setGenForm] = useState({ origenId: '', destinoId: '' });
  const [finForm, setFinForm] = useState({ rutaGeneralId: '', precio: '15' });

  const [editingRutaId, setEditingRutaId] = useState<number | null>(null);
  const [editingPrecio, setEditingPrecio] = useState('');
  const [savingRuta, setSavingRuta] = useState(false);

  const [editingCityId, setEditingCityId] = useState<number | null>(null);
  const [editCityName, setEditCityName] = useState('');
  const [editCityLat, setEditCityLat] = useState('');
  const [editCityLng, setEditCityLng] = useState('');
  const [savingCity, setSavingCity] = useState(false);

  const [mapTarget, setMapTarget] = useState<{
    mode: 'create' | 'edit';
    cityName: string;
    lat: number | null;
    lng: number | null;
  } | null>(null);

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

  const startEditRuta = (id: number, precio: number) => {
    setEditingRutaId(id);
    setEditingPrecio(String(precio));
  };

  const saveEditRuta = async (rutaId: number) => {
    const val = Number(editingPrecio);
    if (!Number.isFinite(val) || val <= 0) {
      toast.error('Ingresa una tarifa numérica válida mayor a 0');
      return;
    }
    setSavingRuta(true);
    try {
      await apiFetch(`/rutas/cooperativas/${ruc}/${rutaId}`, {
        method: 'PUT',
        body: JSON.stringify({ precio: val }),
      });
      setEditingRutaId(null);
      await loadCoop();
      toast.success('Tarifa actualizada');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al actualizar tarifa');
    } finally {
      setSavingRuta(false);
    }
  };

  const deleteRuta = async (rutaId: number) => {
    try {
      await apiFetch(`/rutas/cooperativas/${ruc}/${rutaId}`, { method: 'DELETE' });
      await loadCoop();
      toast.success('Ruta eliminada de la cooperativa');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al eliminar ruta');
    }
  };

  const startEditCity = (c: CiudadItem) => {
    setEditingCityId(c.id);
    setEditCityName(c.nombre);
    setEditCityLat(c.latitud != null ? String(c.latitud) : '');
    setEditCityLng(c.longitud != null ? String(c.longitud) : '');
  };

  const saveEditCity = async (cityId: number) => {
    if (!editCityName.trim()) {
      toast.error('El nombre de la ciudad es requerido');
      return;
    }
    const payload: { nombre: string; latitud?: number | null; longitud?: number | null } = {
      nombre: editCityName.trim(),
    };
    const latTrim = editCityLat.trim();
    const lngTrim = editCityLng.trim();
    if (latTrim !== '' && lngTrim !== '') {
      const latNum = Number(latTrim);
      const lngNum = Number(lngTrim);
      if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
        toast.error('Coordenadas inválidas');
        return;
      }
      payload.latitud = latNum;
      payload.longitud = lngNum;
    } else if (latTrim === '' && lngTrim === '') {
      payload.latitud = null;
      payload.longitud = null;
    }
    setSavingCity(true);
    try {
      await apiFetch(`/rutas/ciudades/${cityId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setEditingCityId(null);
      await Promise.all([loadBase(), loadCoop()]);
      toast.success('Ciudad actualizada');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al actualizar ciudad');
    } finally {
      setSavingCity(false);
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
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const latNum = newCityLat.trim() !== '' ? Number(newCityLat) : NaN;
                    const lngNum = newCityLng.trim() !== '' ? Number(newCityLng) : NaN;
                    setMapTarget({
                      mode: 'create',
                      cityName: newCity.trim(),
                      lat: Number.isFinite(latNum) ? latNum : null,
                      lng: Number.isFinite(lngNum) ? lngNum : null,
                    });
                  }}
                  className="gb-btn-secondary"
                >
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  Elegir en mapa
                </button>
                <button type="submit" className="gb-btn-secondary">
                  Crear ciudad
                </button>
              </div>
            </div>
            {newCityLat.trim() !== '' && newCityLng.trim() !== '' && (
              <div className="text-xs text-surface-600 tabular-nums flex items-center gap-2">
                <span>
                  Ubicación seleccionada: {newCityLat}, {newCityLng}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setNewCityLat('');
                    setNewCityLng('');
                  }}
                  className="text-brand-700 hover:underline font-medium"
                >
                  Limpiar
                </button>
              </div>
            )}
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
              min="0.01"
              max="1000"
              step="0.01"
              inputMode="decimal"
              placeholder="Ej. 3.35"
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
                {isAdmin && (
                  <th scope="col" className="p-4 text-right">
                    Acciones
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100 tabular-nums">
              {finales.map((r) => {
                const isEditing = isAdmin && editingRutaId === r.id;
                return (
                  <tr key={r.id}>
                    <td className="p-4 font-mono whitespace-nowrap">#{r.id}</td>
                    <td className="p-4 font-semibold text-surface-900">
                      {r.rutaGeneral.origen.nombre} → {r.rutaGeneral.destino.nombre}
                    </td>
                    <td className="p-4 font-bold text-brand-700 text-right whitespace-nowrap">
                      {isEditing ? (
                        <input
                          type="number"
                          min="0.01"
                          max="1000"
                          step="0.01"
                          inputMode="decimal"
                          aria-label={`Nueva tarifa para ${r.rutaGeneral.origen.nombre} a ${r.rutaGeneral.destino.nombre}`}
                          value={editingPrecio}
                          onChange={(e) => setEditingPrecio(e.target.value)}
                          className="gb-input w-28 text-right tabular-nums inline-block"
                        />
                      ) : (
                        formatCurrencyEC(r.precio)
                      )}
                    </td>
                    {isAdmin && (
                      <td className="p-4 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={savingRuta}
                              onClick={() => void saveEditRuta(r.id)}
                              className="gb-btn-primary text-xs py-1.5 px-3"
                            >
                              {savingRuta ? 'Guardando...' : 'Guardar'}
                            </button>
                            <button
                              type="button"
                              disabled={savingRuta}
                              onClick={() => setEditingRutaId(null)}
                              className="gb-btn-secondary text-xs py-1.5 px-3"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => startEditRuta(r.id, r.precio)}
                              className="gb-btn-secondary text-xs py-1.5 px-3"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteRuta(r.id)}
                              className="text-xs font-semibold text-danger-700 hover:underline px-2 py-1.5"
                            >
                              Eliminar
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {isAdmin && ciudades.length > 0 && (
        <details className="gb-panel p-4">
          <summary className="cursor-pointer text-sm font-bold text-surface-900">
            Ciudades registradas ({ciudades.length})
          </summary>
          <ul className="mt-3 divide-y divide-surface-200 text-sm">
            {ciudades.map((c) => {
              const isEditingCity = editingCityId === c.id;
              return (
                <li key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                  {isEditingCity ? (
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                      <input
                        type="text"
                        aria-label="Nombre de la ciudad"
                        value={editCityName}
                        onChange={(e) => setEditCityName(e.target.value)}
                        className="gb-input sm:col-span-2"
                      />
                      <input
                        type="number"
                        step="any"
                        min="-90"
                        max="90"
                        placeholder="Latitud"
                        aria-label="Latitud"
                        value={editCityLat}
                        onChange={(e) => setEditCityLat(e.target.value)}
                        className="gb-input tabular-nums"
                      />
                      <input
                        type="number"
                        step="any"
                        min="-180"
                        max="180"
                        placeholder="Longitud"
                        aria-label="Longitud"
                        value={editCityLng}
                        onChange={(e) => setEditCityLng(e.target.value)}
                        className="gb-input tabular-nums"
                      />
                    </div>
                  ) : (
                    <div className="min-w-0">
                      <span className="font-semibold text-surface-900">{c.nombre}</span>
                      <span className="ml-2 text-xs text-surface-600 tabular-nums">
                        {c.latitud != null && c.longitud != null
                          ? `${c.latitud}, ${c.longitud}`
                          : 'Sin coordenadas'}
                      </span>
                    </div>
                  )}

                  {isEditingCity ? (
                    <div className="inline-flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={savingCity}
                        onClick={() => {
                          const latNum = editCityLat.trim() !== '' ? Number(editCityLat) : NaN;
                          const lngNum = editCityLng.trim() !== '' ? Number(editCityLng) : NaN;
                          setMapTarget({
                            mode: 'edit',
                            cityName: editCityName.trim(),
                            lat: Number.isFinite(latNum) ? latNum : null,
                            lng: Number.isFinite(lngNum) ? lngNum : null,
                          });
                        }}
                        className="gb-btn-secondary text-xs py-1.5 px-3"
                      >
                        <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                        Mapa
                      </button>
                      <button
                        type="button"
                        disabled={savingCity}
                        onClick={() => void saveEditCity(c.id)}
                        className="gb-btn-primary text-xs py-1.5 px-3"
                      >
                        {savingCity ? 'Guardando...' : 'Guardar'}
                      </button>
                      <button
                        type="button"
                        disabled={savingCity}
                        onClick={() => setEditingCityId(null)}
                        className="gb-btn-secondary text-xs py-1.5 px-3"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startEditCity(c)}
                      className="gb-btn-secondary text-xs py-1.5 px-3 shrink-0"
                    >
                      Editar
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}

      {mapTarget && (
        <CityMapPicker
          isOpen={true}
          cityName={mapTarget.cityName}
          initialLat={mapTarget.lat}
          initialLng={mapTarget.lng}
          onClose={() => setMapTarget(null)}
          onConfirm={(coords) => {
            if (mapTarget.mode === 'create') {
              setNewCityLat(String(coords.latitud));
              setNewCityLng(String(coords.longitud));
            } else {
              setEditCityLat(String(coords.latitud));
              setEditCityLng(String(coords.longitud));
            }
            setMapTarget(null);
          }}
        />
      )}
    </div>
  );
};
