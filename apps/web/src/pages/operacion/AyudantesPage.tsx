import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import { useCoopRucSelector } from './UnidadesPage';

export const AyudantesPage = () => {
  const { ruc, setRuc, coops, isAdmin } = useCoopRucSelector();
  const [list, setList] = useState<Array<{ cedula: string; nombres: string; celular: string | null }>>([]);
  const [form, setForm] = useState({ cedula: '', nombres: '', celular: '' });

  const load = () => {
    if (!ruc) return;
    apiFetch<typeof list>(`/cooperativas/${ruc}/ayudantes`).then(setList).catch(() => {});
  };
  useEffect(() => { load(); }, [ruc]);

  const crear = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/cooperativas/${ruc}/ayudantes`, { method: 'POST', body: JSON.stringify(form) });
      toast.success('Ayudante registrado');
      setForm({ cedula: '', nombres: '', celular: '' });
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-2xl border border-surface-200 flex justify-between items-center">
        <h1 className="text-2xl font-bold">Ayudantes</h1>
        {isAdmin && (
          <select value={ruc} onChange={(e) => setRuc(e.target.value)} className="rounded-xl border px-3 py-2 text-sm">
            {coops.map((c) => <option key={c.ruc} value={c.ruc}>{c.nombre}</option>)}
          </select>
        )}
      </div>
      <form onSubmit={crear} className="bg-white p-5 rounded-2xl border border-surface-200 grid grid-cols-1 md:grid-cols-4 gap-3">
        <input required minLength={10} placeholder="Cédula" value={form.cedula} onChange={(e) => setForm({ ...form, cedula: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
        <input required placeholder="Nombres" value={form.nombres} onChange={(e) => setForm({ ...form, nombres: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
        <input placeholder="Celular" value={form.celular} onChange={(e) => setForm({ ...form, celular: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
        <button type="submit" className="rounded-xl bg-brand-600 text-white font-bold text-sm">Agregar Ayudante</button>
      </form>
      <div className="bg-white rounded-2xl border border-surface-200 overflow-hidden">
        <table className="w-full text-sm text-left">
          <thead className="bg-surface-50 text-xs uppercase text-surface-500">
            <tr><th className="p-4">Cédula</th><th className="p-4">Nombres</th><th className="p-4">Celular</th></tr>
          </thead>
          <tbody className="divide-y divide-surface-100">
            {list.map((a) => (
              <tr key={a.cedula}><td className="p-4 font-mono">{a.cedula}</td><td className="p-4 font-semibold">{a.nombres}</td><td className="p-4">{a.celular || '-'}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
