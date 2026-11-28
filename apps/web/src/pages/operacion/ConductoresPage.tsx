import { useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import { useCoopRucSelector } from './UnidadesPage';

export const ConductoresPage = () => {
  const { ruc, setRuc, coops, isAdmin } = useCoopRucSelector();
  const [list, setList] = useState<Array<{ cedula: string; nombre: string; celular: string | null }>>([]);
  const [form, setForm] = useState({ cedula: '', nombre: '', celular: '' });
  const [tempKeyShown, setTempKeyShown] = useState<{ cedula: string; clave: string } | null>(null);

  const load = () => {
    if (!ruc) return;
    apiFetch<typeof list>(`/cooperativas/${ruc}/conductores`).then(setList).catch(() => {});
  };
  useEffect(() => { load(); }, [ruc]);

  const crear = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ cedula: string; claveTemporal: string }>(`/cooperativas/${ruc}/conductores`, {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setTempKeyShown({ cedula: res.cedula, clave: res.claveTemporal });
      toast.success('Conductor registrado con clave temporal de 24 h');
      setForm({ cedula: '', nombre: '', celular: '' });
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error');
    }
  };

  const reemitirClave = async (cedula: string) => {
    try {
      const res = await apiFetch<{ claveTemporal: string }>(`/cooperativas/${ruc}/conductores/${cedula}/clave-temporal`, {
        method: 'POST',
      });
      setTempKeyShown({ cedula, clave: res.claveTemporal });
      toast.success('Nueva clave temporal emitida');
    } catch {
      toast.error('No se pudo emitir clave');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-2xl border border-surface-200 flex justify-between items-center">
        <h1 className="text-2xl font-bold">Conductores</h1>
        {isAdmin && (
          <select value={ruc} onChange={(e) => setRuc(e.target.value)} className="rounded-xl border px-3 py-2 text-sm">
            {coops.map((c) => <option key={c.ruc} value={c.ruc}>{c.nombre}</option>)}
          </select>
        )}
      </div>

      {tempKeyShown && (
        <div className="bg-brand-50 border border-brand-300 rounded-2xl p-4 text-sm text-brand-900">
          <strong>Clave temporal (24h) para {tempKeyShown.cedula}:</strong>{' '}
          <code className="bg-white px-2 py-1 rounded font-mono font-bold">{tempKeyShown.clave}</code>
        </div>
      )}

      <form onSubmit={crear} className="bg-white p-5 rounded-2xl border border-surface-200 grid grid-cols-1 md:grid-cols-4 gap-3">
        <input required minLength={10} placeholder="Cédula" value={form.cedula} onChange={(e) => setForm({ ...form, cedula: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
        <input required placeholder="Nombre completo" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
        <input placeholder="Celular" value={form.celular} onChange={(e) => setForm({ ...form, celular: e.target.value })} className="rounded-xl border px-3 py-2 text-sm" />
        <button type="submit" className="rounded-xl bg-brand-600 text-white font-bold text-sm">Registrar Conductor</button>
      </form>

      <div className="bg-white rounded-2xl border border-surface-200 overflow-hidden">
        <table className="w-full text-sm text-left">
          <thead className="bg-surface-50 text-xs uppercase text-surface-500">
            <tr><th className="p-4">Cédula</th><th className="p-4">Nombre</th><th className="p-4">Celular</th><th className="p-4 text-right">Credencial</th></tr>
          </thead>
          <tbody className="divide-y divide-surface-100">
            {list.map((c) => (
              <tr key={c.cedula}>
                <td className="p-4 font-mono">{c.cedula}</td>
                <td className="p-4 font-semibold">{c.nombre}</td>
                <td className="p-4">{c.celular || '-'}</td>
                <td className="p-4 text-right">
                  <button onClick={() => reemitirClave(c.cedula)} className="inline-flex items-center gap-1 text-xs font-bold text-brand-700 bg-brand-50 px-3 py-1.5 rounded-lg">
                    <KeyRound className="w-3.5 h-3.5" /> Nueva Clave 24h
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
