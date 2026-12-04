import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import { useCoopRucSelector } from './UnidadesPage';
import { EmptyState, ErrorBanner, PageHeader, TableSkeleton } from '../../components/PageState';

export const AyudantesPage = () => {
  const { ruc, setRuc, coops, isAdmin } = useCoopRucSelector();
  const [list, setList] = useState<Array<{ cedula: string; nombres: string; celular: string | null }>>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [form, setForm] = useState({ cedula: '', nombres: '', celular: '' });

  const load = useCallback(async () => {
    if (!ruc) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<typeof list>(`/cooperativas/${ruc}/ayudantes`);
      setList(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No pudimos cargar los ayudantes.');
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
      await apiFetch(`/cooperativas/${ruc}/ayudantes`, { method: 'POST', body: JSON.stringify(form) });
      toast.success('Ayudante registrado');
      setForm({ cedula: '', nombres: '', celular: '' });
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al registrar ayudante');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ayudantes"
        subtitle="Personal de apoyo en cabina y terminal asignado a la cooperativa."
        actions={
          isAdmin && (
            <div className="min-w-[220px]">
              <label htmlFor="ayudantes-coop" className="gb-label">
                Cooperativa
              </label>
              <select
                id="ayudantes-coop"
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
        aria-labelledby="ayudante-form-title"
        className="gb-panel p-5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
      >
        <h2 id="ayudante-form-title" className="sr-only">
          Agregar ayudante
        </h2>
        <div>
          <label htmlFor="ayudante-cedula" className="gb-label">
            Cédula
          </label>
          <input
            id="ayudante-cedula"
            name="cedula"
            type="text"
            inputMode="numeric"
            required
            minLength={10}
            value={form.cedula}
            onChange={(e) => setForm({ ...form, cedula: e.target.value })}
            className="gb-input tabular-nums"
          />
        </div>
        <div>
          <label htmlFor="ayudante-nombres" className="gb-label">
            Nombres completos
          </label>
          <input
            id="ayudante-nombres"
            name="nombres"
            type="text"
            autoComplete="name"
            required
            value={form.nombres}
            onChange={(e) => setForm({ ...form, nombres: e.target.value })}
            className="gb-input"
          />
        </div>
        <div>
          <label htmlFor="ayudante-celular" className="gb-label">
            Celular (opcional)
          </label>
          <input
            id="ayudante-celular"
            name="celular"
            type="tel"
            autoComplete="tel"
            value={form.celular}
            onChange={(e) => setForm({ ...form, celular: e.target.value })}
            className="gb-input tabular-nums"
          />
        </div>
        <button type="submit" className="gb-btn-primary">
          Agregar ayudante
        </button>
      </form>

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={load} />}

      {loading ? (
        <TableSkeleton label="Cargando ayudantes..." />
      ) : !errorMsg && list.length === 0 ? (
        <EmptyState
          title="No hay ayudantes registrados"
          description="Agrega ayudantes de ruta usando el formulario superior."
        />
      ) : (
        <div className="gb-panel overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <caption className="sr-only">Ayudantes registrados en la cooperativa</caption>
            <thead className="bg-surface-50 border-b border-surface-200 text-xs font-semibold text-surface-600">
              <tr>
                <th scope="col" className="p-4">
                  Cédula
                </th>
                <th scope="col" className="p-4">
                  Nombres
                </th>
                <th scope="col" className="p-4">
                  Celular
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100 tabular-nums">
              {list.map((a) => (
                <tr key={a.cedula}>
                  <td className="p-4 font-mono whitespace-nowrap">{a.cedula}</td>
                  <td className="p-4 font-semibold text-surface-900">{a.nombres}</td>
                  <td className="p-4 text-surface-700 whitespace-nowrap">{a.celular || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
