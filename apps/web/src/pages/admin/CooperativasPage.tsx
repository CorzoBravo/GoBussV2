import { useEffect, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';

interface Cooperativa {
  ruc: string;
  nombre: string;
  direccion: string;
  correo: string | null;
  telefono: string | null;
  estado: 'PENDIENTE' | 'APROBADA' | 'RECHAZADA';
}

export const CooperativasPage = () => {
  const [items, setItems] = useState<Cooperativa[]>([]);
  const [form, setForm] = useState({ ruc: '', nombre: '', direccion: '', correo: '', telefono: '', clave: '' });
  const [showCreate, setShowCreate] = useState(false);

  const load = () => {
    apiFetch<{ content: Cooperativa[] }>('/cooperativas')
      .then((res) => setItems(res.content))
      .catch(() => toast.error('Error al cargar cooperativas'));
  };

  useEffect(() => {
    load();
  }, []);

  const crear = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/cooperativas', { method: 'POST', body: JSON.stringify(form) });
      toast.success('Cooperativa creada (pendiente de aprobación)');
      setShowCreate(false);
      setForm({ ruc: '', nombre: '', direccion: '', correo: '', telefono: '', clave: '' });
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al crear');
    }
  };

  const cambiarEstado = async (ruc: string, accion: 'aprobar' | 'rechazar') => {
    try {
      await apiFetch(`/cooperativas/${ruc}/${accion}`, { method: 'PATCH' });
      toast.success(`Cooperativa ${accion === 'aprobar' ? 'aprobada' : 'rechazada'}`);
      load();
    } catch {
      toast.error('Error al actualizar estado');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center bg-white p-6 rounded-2xl border border-surface-200">
        <div>
          <h1 className="text-2xl font-bold">Cooperativas</h1>
          <p className="text-sm text-surface-500">Gestión y aprobación de operadoras</p>
        </div>
        <button
          onClick={() => setShowCreate((s) => !s)}
          className="px-4 py-2 rounded-xl bg-brand-600 text-white text-sm font-bold flex items-center gap-2"
        >
          <Plus className="w-4 h-4" /> Nueva Cooperativa
        </button>
      </div>

      {showCreate && (
        <form onSubmit={crear} className="bg-white p-6 rounded-2xl border border-surface-200 grid grid-cols-1 md:grid-cols-3 gap-3">
          <input required placeholder="RUC (10-13 dígitos)" value={form.ruc} onChange={(e) => setForm({ ...form, ruc: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
          <input required placeholder="Nombre" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
          <input required placeholder="Dirección" value={form.direccion} onChange={(e) => setForm({ ...form, direccion: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
          <input type="email" placeholder="Correo" value={form.correo} onChange={(e) => setForm({ ...form, correo: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
          <input placeholder="Teléfono" value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
          <input required type="password" minLength={8} placeholder="Clave acceso (mín. 8)" value={form.clave} onChange={(e) => setForm({ ...form, clave: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
          <div className="md:col-span-3 flex justify-end">
            <button type="submit" className="px-5 py-2 rounded-xl bg-brand-600 text-white font-bold text-sm">Guardar</button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-2xl border border-surface-200 overflow-hidden">
        <table className="w-full text-sm text-left">
          <thead className="bg-surface-50 text-xs uppercase text-surface-500">
            <tr>
              <th className="p-4">RUC</th>
              <th className="p-4">Nombre</th>
              <th className="p-4">Estado</th>
              <th className="p-4 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-100">
            {items.map((c) => (
              <tr key={c.ruc}>
                <td className="p-4 font-mono">{c.ruc}</td>
                <td className="p-4 font-semibold">{c.nombre}</td>
                <td className="p-4">
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-surface-100">{c.estado}</span>
                </td>
                <td className="p-4 text-right space-x-2">
                  {c.estado !== 'APROBADA' && (
                    <button onClick={() => cambiarEstado(c.ruc, 'aprobar')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-success-100 text-success-700 text-xs font-bold">
                      <Check className="w-3.5 h-3.5" /> Aprobar
                    </button>
                  )}
                  {c.estado !== 'RECHAZADA' && (
                    <button onClick={() => cambiarEstado(c.ruc, 'rechazar')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-danger-100 text-danger-700 text-xs font-bold">
                      <X className="w-3.5 h-3.5" /> Rechazar
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
