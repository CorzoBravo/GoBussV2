import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import { useAuth } from '../../context/AuthProvider';

export function useCoopRucSelector() {
  const { user } = useAuth();
  const [coops, setCoops] = useState<Array<{ ruc: string; nombre: string }>>([]);
  const [ruc, setRuc] = useState<string>(user?.cooperativaRuc || '');

  useEffect(() => {
    if (user?.role === 'ADMIN') {
      apiFetch<{ content: Array<{ ruc: string; nombre: string }> }>('/cooperativas')
        .then((res) => {
          setCoops(res.content);
          if (!ruc && res.content.length > 0) setRuc(res.content[0].ruc);
        })
        .catch(() => {});
    } else if (user?.cooperativaRuc) {
      setRuc(user.cooperativaRuc);
    }
  }, [user]);

  return { ruc, setRuc, coops, isAdmin: user?.role === 'ADMIN' };
}

export const UnidadesPage = () => {
  const { ruc, setRuc, coops, isAdmin } = useCoopRucSelector();
  const [list, setList] = useState<Array<{ id: number; numero: number; placa: string; modelo: string | null; capacidad: number }>>([]);
  const [form, setForm] = useState({ numero: '', placa: '', modelo: '', capacidad: '40' });

  const load = () => {
    if (!ruc) return;
    apiFetch<typeof list>(`/cooperativas/${ruc}/unidades`).then(setList).catch(() => {});
  };
  useEffect(() => { load(); }, [ruc]);

  const crear = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/cooperativas/${ruc}/unidades`, {
        method: 'POST',
        body: JSON.stringify({
          numero: Number(form.numero),
          placa: form.placa,
          modelo: form.modelo || undefined,
          capacidad: Number(form.capacidad),
        }),
      });
      toast.success('Unidad registrada');
      setForm({ numero: '', placa: '', modelo: '', capacidad: '40' });
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-2xl border border-surface-200 flex flex-wrap justify-between items-center gap-4">
        <h1 className="text-2xl font-bold">Unidades / Buses</h1>
        {isAdmin && (
          <select value={ruc} onChange={(e) => setRuc(e.target.value)} className="rounded-xl border px-3 py-2 text-sm">
            {coops.map((c) => <option key={c.ruc} value={c.ruc}>{c.nombre}</option>)}
          </select>
        )}
      </div>
      <form onSubmit={crear} className="bg-white p-5 rounded-2xl border border-surface-200 grid grid-cols-1 md:grid-cols-5 gap-3">
        <input required type="number" placeholder="N° Unidad" value={form.numero} onChange={(e) => setForm({ ...form, numero: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
        <input required placeholder="Placa (PBA-1234)" value={form.placa} onChange={(e) => setForm({ ...form, placa: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
        <input placeholder="Modelo" value={form.modelo} onChange={(e) => setForm({ ...form, modelo: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
        <input required type="number" placeholder="Capacidad" value={form.capacidad} onChange={(e) => setForm({ ...form, capacidad: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
        <button type="submit" className="rounded-xl bg-brand-600 text-white font-bold text-sm">Agregar Unidad</button>
      </form>
      <div className="bg-white rounded-2xl border border-surface-200 overflow-hidden">
        <table className="w-full text-sm text-left">
          <thead className="bg-surface-50 text-xs uppercase text-surface-500">
            <tr><th className="p-4">Número</th><th className="p-4">Placa</th><th className="p-4">Modelo</th><th className="p-4">Capacidad</th></tr>
          </thead>
          <tbody className="divide-y divide-surface-100">
            {list.map((u) => (
              <tr key={u.id}><td className="p-4 font-bold">#{u.numero}</td><td className="p-4 font-mono">{u.placa}</td><td className="p-4">{u.modelo || '-'}</td><td className="p-4">{u.capacidad} asientos</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
