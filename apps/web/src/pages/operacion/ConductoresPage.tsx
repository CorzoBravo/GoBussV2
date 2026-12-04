import { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import { useCoopRucSelector } from './UnidadesPage';
import { EmptyState, ErrorBanner, PageHeader, TableSkeleton } from '../../components/PageState';

export const ConductoresPage = () => {
  const { ruc, setRuc, coops, isAdmin } = useCoopRucSelector();
  const [list, setList] = useState<Array<{ cedula: string; nombre: string; celular: string | null }>>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [form, setForm] = useState({ cedula: '', nombre: '', celular: '' });
  const [tempKeyShown, setTempKeyShown] = useState<{ cedula: string; clave: string } | null>(null);

  const load = useCallback(async () => {
    if (!ruc) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<typeof list>(`/cooperativas/${ruc}/conductores`);
      setList(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No pudimos cargar los conductores.');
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
      const res = await apiFetch<{ cedula: string; claveTemporal: string }>(`/cooperativas/${ruc}/conductores`, {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setTempKeyShown({ cedula: res.cedula, clave: res.claveTemporal });
      toast.success('Conductor registrado con clave temporal de 24 h');
      setForm({ cedula: '', nombre: '', celular: '' });
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al registrar conductor');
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
      toast.error('No se pudo emitir la clave temporal');
    }
  };

  const copiarClave = async (clave: string) => {
    try {
      await navigator.clipboard.writeText(clave);
      toast.success('Clave copiada al portapapeles');
    } catch {
      toast.error('No se pudo copiar automáticamente');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Conductores"
        subtitle="Registra conductores habilitados y emite claves temporales de primer ingreso."
        actions={
          isAdmin && (
            <div className="min-w-[220px]">
              <label htmlFor="conductores-coop" className="gb-label">
                Cooperativa
              </label>
              <select
                id="conductores-coop"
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

      {tempKeyShown && (
        <div
          role="status"
          aria-live="polite"
          className="bg-brand-50 border border-brand-300 rounded-xl p-4 text-sm text-brand-950 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="tabular-nums">
            <strong>Clave temporal (24 h) para {tempKeyShown.cedula}:</strong>{' '}
            <code className="bg-white border border-brand-200 px-2 py-1 rounded font-mono font-bold">
              {tempKeyShown.clave}
            </code>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void copiarClave(tempKeyShown.clave)}
              className="gb-btn-secondary min-h-[36px] px-3 py-1 text-xs"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              Copiar clave
            </button>
            <button
              type="button"
              onClick={() => setTempKeyShown(null)}
              aria-label="Ocultar clave temporal"
              className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-brand-900 hover:bg-brand-100"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={crear}
        aria-labelledby="conductor-form-title"
        className="gb-panel p-5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
      >
        <h2 id="conductor-form-title" className="sr-only">
          Registrar conductor
        </h2>
        <div>
          <label htmlFor="conductor-cedula" className="gb-label">
            Cédula
          </label>
          <input
            id="conductor-cedula"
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
          <label htmlFor="conductor-nombre" className="gb-label">
            Nombre completo
          </label>
          <input
            id="conductor-nombre"
            name="nombre"
            type="text"
            autoComplete="name"
            required
            value={form.nombre}
            onChange={(e) => setForm({ ...form, nombre: e.target.value })}
            className="gb-input"
          />
        </div>
        <div>
          <label htmlFor="conductor-celular" className="gb-label">
            Celular (opcional)
          </label>
          <input
            id="conductor-celular"
            name="celular"
            type="tel"
            autoComplete="tel"
            value={form.celular}
            onChange={(e) => setForm({ ...form, celular: e.target.value })}
            className="gb-input tabular-nums"
          />
        </div>
        <button type="submit" className="gb-btn-primary">
          Registrar conductor
        </button>
      </form>

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={load} />}

      {loading ? (
        <TableSkeleton label="Cargando conductores..." />
      ) : !errorMsg && list.length === 0 ? (
        <EmptyState
          title="No hay conductores registrados"
          description="Registra al menos un conductor para asignarlo a los horarios de salida."
        />
      ) : (
        <div className="gb-panel overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <caption className="sr-only">Conductores registrados en la cooperativa</caption>
            <thead className="bg-surface-50 border-b border-surface-200 text-xs font-semibold text-surface-600">
              <tr>
                <th scope="col" className="p-4">
                  Cédula
                </th>
                <th scope="col" className="p-4">
                  Nombre
                </th>
                <th scope="col" className="p-4">
                  Celular
                </th>
                <th scope="col" className="p-4 text-right">
                  Credencial
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100 tabular-nums">
              {list.map((c) => (
                <tr key={c.cedula}>
                  <td className="p-4 font-mono whitespace-nowrap">{c.cedula}</td>
                  <td className="p-4 font-semibold text-surface-900">{c.nombre}</td>
                  <td className="p-4 text-surface-700 whitespace-nowrap">{c.celular || '—'}</td>
                  <td className="p-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => void reemitirClave(c.cedula)}
                      className="inline-flex items-center gap-1.5 min-h-[36px] text-xs font-semibold text-brand-800 bg-brand-50 border border-brand-200 hover:bg-brand-100 px-3 py-1.5 rounded-lg transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                      Nueva clave 24h
                    </button>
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
