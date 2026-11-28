import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import { useCoopRucSelector } from './UnidadesPage';

export const RutasPage = () => {
  const { ruc, setRuc, coops, isAdmin } = useCoopRucSelector();
  const [ciudades, setCiudades] = useState<Array<{ id: number; nombre: string }>>([]);
  const [generales, setGenerales] = useState<Array<{ id: number; origen: { nombre: string }; destino: { nombre: string } }>>([]);
  const [finales, setFinales] = useState<Array<{ id: number; precio: number; rutaGeneral: { origen: { nombre: string }; destino: { nombre: string } } }>>([]);
  const [newCity, setNewCity] = useState('');
  const [genForm, setGenForm] = useState({ origenId: '', destinoId: '' });
  const [finForm, setFinForm] = useState({ rutaGeneralId: '', precio: '15' });

  const loadBase = () => {
    apiFetch<typeof ciudades>('/rutas/ciudades').then(setCiudades).catch(() => {});
    apiFetch<typeof generales>('/rutas/generales').then(setGenerales).catch(() => {});
  };
  const loadCoop = () => {
    if (!ruc) return;
    apiFetch<typeof finales>(`/rutas/cooperativas/${ruc}`).then(setFinales).catch(() => {});
  };

  useEffect(() => { loadBase(); }, []);
  useEffect(() => { loadCoop(); }, [ruc]);

  const addCiudad = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/rutas/ciudades', { method: 'POST', body: JSON.stringify({ nombre: newCity }) });
      setNewCity('');
      loadBase();
      toast.success('Ciudad agregada');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error');
    }
  };

  const addGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/rutas/generales', {
        method: 'POST',
        body: JSON.stringify({ origenId: Number(genForm.origenId), destinoId: Number(genForm.destinoId) }),
      });
      loadBase();
      toast.success('Ruta general creada');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error');
    }
  };

  const addFinal = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/rutas/cooperativas/${ruc}`, {
        method: 'POST',
        body: JSON.stringify({ rutaGeneralId: Number(finForm.rutaGeneralId), precio: Number(finForm.precio) }),
      });
      loadCoop();
      toast.success('Tarifa asignada a la cooperativa');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-2xl border border-surface-200 flex justify-between items-center">
        <h1 className="text-2xl font-bold">Rutas y Tarifas</h1>
        {isAdmin && (
          <select value={ruc} onChange={(e) => setRuc(e.target.value)} className="rounded-xl border px-3 py-2 text-sm">
            {coops.map((c) => <option key={c.ruc} value={c.ruc}>{c.nombre}</option>)}
          </select>
        )}
      </div>

      {isAdmin && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <form onSubmit={addCiudad} className="bg-white p-5 rounded-2xl border border-surface-200 flex gap-2">
            <input required placeholder="Nueva ciudad" value={newCity} onChange={(e) => setNewCity(e.target.value)} className="flex-1 rounded-xl border px-3 py-2 text-sm" />
            <button type="submit" className="px-4 py-2 rounded-xl bg-surface-900 text-white text-sm font-bold">Crear Ciudad</button>
          </form>
          <form onSubmit={addGeneral} className="bg-white p-5 rounded-2xl border border-surface-200 flex gap-2">
            <select required value={genForm.origenId} onChange={(e) => setGenForm({ ...genForm, origenId: e.target.value })} className="flex-1 rounded-xl border px-2 py-2 text-sm">
              <option value="">Origen</option>
              {ciudades.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
            <select required value={genForm.destinoId} onChange={(e) => setGenForm({ ...genForm, destinoId: e.target.value })} className="flex-1 rounded-xl border px-2 py-2 text-sm">
              <option value="">Destino</option>
              {ciudades.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
            <button type="submit" className="px-4 py-2 rounded-xl bg-brand-600 text-white text-sm font-bold">Crear Ruta</button>
          </form>
        </div>
      )}

      {ruc && (
        <form onSubmit={addFinal} className="bg-white p-5 rounded-2xl border border-surface-200 grid grid-cols-1 md:grid-cols-3 gap-3">
          <select required value={finForm.rutaGeneralId} onChange={(e) => setFinForm({ ...finForm, rutaGeneralId: e.target.value })} className="rounded-xl border px-3 py-2 text-sm">
            <option value="">Seleccionar ruta general</option>
            {generales.map((g) => <option key={g.id} value={g.id}>{g.origen.nombre} → {g.destino.nombre}</option>)}
          </select>
          <input required type="number" step="0.5" placeholder="Tarifa USD" value={finForm.precio} onChange={(e) => setFinForm({ ...finForm, precio: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
          <button type="submit" className="rounded-xl bg-brand-600 text-white font-bold text-sm">Asignar Tarifa</button>
        </form>
      )}

      <div className="bg-white rounded-2xl border border-surface-200 overflow-hidden">
        <table className="w-full text-sm text-left">
          <thead className="bg-surface-50 text-xs uppercase text-surface-500">
            <tr><th className="p-4">ID</th><th className="p-4">Ruta</th><th className="p-4">Tarifa</th></tr>
          </thead>
          <tbody className="divide-y divide-surface-100">
            {finales.map((r) => (
              <tr key={r.id}>
                <td className="p-4 font-mono">#{r.id}</td>
                <td className="p-4 font-semibold">{r.rutaGeneral.origen.nombre} → {r.rutaGeneral.destino.nombre}</td>
                <td className="p-4 font-bold text-brand-700">${r.precio.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
