import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import { useAuth } from '../../context/AuthProvider';
import { EmptyState, ErrorBanner, PageHeader, TableSkeleton } from '../../components/PageState';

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
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [form, setForm] = useState({ numero: '', placa: '', modelo: '', capacidad: '40' });

  const load = useCallback(async () => {
    if (!ruc) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<typeof list>(`/cooperativas/${ruc}/unidades`);
      setList(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No pudimos cargar las unidades.');
    } finally {
      setLoading(false);
    }
  }, [ruc]);

  useEffect(() => {
    void load();
  }, [load]);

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
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al registrar unidad');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Unidades y buses"
        subtitle="Administra los vehículos habilitados y su capacidad de asientos."
        actions={
          isAdmin && (
            <div className="min-w-[220px]">
              <label htmlFor="unidades-coop" className="gb-label">
                Cooperativa
              </label>
              <select
                id="unidades-coop"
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

      <form
        onSubmit={crear}
        aria-labelledby="unidad-form-title"
        className="gb-panel p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
      >
        <h2 id="unidad-form-title" className="sr-only">
          Registrar nueva unidad
        </h2>
        <div>
          <label htmlFor="unidad-numero" className="gb-label">
            N° de unidad
          </label>
          <input
            id="unidad-numero"
            name="numero"
            required
            type="number"
            inputMode="numeric"
            min="1"
            value={form.numero}
            onChange={(e) => setForm({ ...form, numero: e.target.value })}
            className="gb-input tabular-nums"
          />
        </div>
        <div>
          <label htmlFor="unidad-placa" className="gb-label">
            Placa
          </label>
          <input
            id="unidad-placa"
            name="placa"
            required
            type="text"
            autoCapitalize="characters"
            placeholder="PBA-1234"
            value={form.placa}
            onChange={(e) => setForm({ ...form, placa: e.target.value })}
            className="gb-input font-mono"
          />
        </div>
        <div>
          <label htmlFor="unidad-modelo" className="gb-label">
            Modelo (opcional)
          </label>
          <input
            id="unidad-modelo"
            name="modelo"
            type="text"
            value={form.modelo}
            onChange={(e) => setForm({ ...form, modelo: e.target.value })}
            className="gb-input"
          />
        </div>
        <div>
          <label htmlFor="unidad-capacidad" className="gb-label">
            Capacidad (asientos)
          </label>
          <input
            id="unidad-capacidad"
            name="capacidad"
            required
            type="number"
            inputMode="numeric"
            min="1"
            value={form.capacidad}
            onChange={(e) => setForm({ ...form, capacidad: e.target.value })}
            className="gb-input tabular-nums"
          />
        </div>
        <button type="submit" className="gb-btn-primary">
          Agregar unidad
        </button>
      </form>

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={load} />}

      {loading ? (
        <TableSkeleton label="Cargando unidades..." />
      ) : !errorMsg && list.length === 0 ? (
        <EmptyState
          title="No hay unidades registradas"
          description="Agrega el primer bus de la cooperativa para programar horarios."
        />
      ) : (
        <div className="gb-panel overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <caption className="sr-only">Unidades registradas en la cooperativa</caption>
            <thead className="bg-surface-50 border-b border-surface-200 text-xs font-semibold text-surface-600">
              <tr>
                <th scope="col" className="p-4">
                  Número
                </th>
                <th scope="col" className="p-4">
                  Placa
                </th>
                <th scope="col" className="p-4">
                  Modelo
                </th>
                <th scope="col" className="p-4 text-right">
                  Capacidad
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100 tabular-nums">
              {list.map((u) => (
                <tr key={u.id}>
                  <td className="p-4 font-bold text-surface-900 whitespace-nowrap">#{u.numero}</td>
                  <td className="p-4 font-mono whitespace-nowrap">{u.placa}</td>
                  <td className="p-4 text-surface-700">{u.modelo || '—'}</td>
                  <td className="p-4 text-right whitespace-nowrap">{u.capacidad} asientos</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
