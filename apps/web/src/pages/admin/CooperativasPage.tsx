import { useCallback, useEffect, useState } from 'react';
import { Check, Clock, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import { EmptyState, ErrorBanner, PageHeader, TableSkeleton } from '../../components/PageState';

interface Cooperativa {
  ruc: string;
  nombre: string;
  direccion: string;
  correo: string | null;
  telefono: string | null;
  estado: 'PENDIENTE' | 'APROBADA' | 'RECHAZADA';
}

const ESTADO_META: Record<Cooperativa['estado'], { label: string; className: string; icon: typeof Check }> = {
  APROBADA: {
    label: 'Aprobada',
    className: 'bg-success-50 text-success-800 border border-success-200',
    icon: Check,
  },
  PENDIENTE: {
    label: 'Pendiente',
    className: 'bg-warning-100 text-warning-900 border border-warning-300',
    icon: Clock,
  },
  RECHAZADA: {
    label: 'Rechazada',
    className: 'bg-danger-50 text-danger-800 border border-danger-200',
    icon: X,
  },
};

export const CooperativasPage = () => {
  const [items, setItems] = useState<Cooperativa[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [form, setForm] = useState({ ruc: '', nombre: '', direccion: '', correo: '', telefono: '', clave: '' });
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ content: Cooperativa[] }>('/cooperativas');
      setItems(res.content);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al cargar cooperativas.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const crear = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/cooperativas', { method: 'POST', body: JSON.stringify(form) });
      toast.success('Cooperativa registrada (pendiente de aprobación)');
      setShowCreate(false);
      setForm({ ruc: '', nombre: '', direccion: '', correo: '', telefono: '', clave: '' });
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al crear cooperativa');
    } finally {
      setSubmitting(false);
    }
  };

  const cambiarEstado = async (ruc: string, accion: 'aprobar' | 'rechazar') => {
    try {
      await apiFetch(`/cooperativas/${ruc}/${accion}`, { method: 'PATCH' });
      toast.success(`Cooperativa ${accion === 'aprobar' ? 'aprobada' : 'rechazada'}`);
      await load();
    } catch {
      toast.error('Error al actualizar estado');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cooperativas"
        subtitle="Registro y aprobación de operadoras interprovinciales."
        actions={
          <button
            type="button"
            aria-expanded={showCreate}
            onClick={() => setShowCreate((s) => !s)}
            className="gb-btn-primary"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Nueva cooperativa
          </button>
        }
      />

      {showCreate && (
        <form
          onSubmit={crear}
          aria-labelledby="coop-create-title"
          className="gb-panel p-5 space-y-4"
        >
          <h2 id="coop-create-title" className="font-bold text-surface-900">
            Registrar cooperativa
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="coop-ruc" className="gb-label">
                RUC (10 a 13 dígitos)
              </label>
              <input
                id="coop-ruc"
                name="ruc"
                type="text"
                inputMode="numeric"
                required
                value={form.ruc}
                onChange={(e) => setForm({ ...form, ruc: e.target.value })}
                className="gb-input tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="coop-nombre" className="gb-label">
                Nombre de la cooperativa
              </label>
              <input
                id="coop-nombre"
                name="nombre"
                type="text"
                autoComplete="organization"
                required
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                className="gb-input"
              />
            </div>
            <div>
              <label htmlFor="coop-direccion" className="gb-label">
                Dirección matriz
              </label>
              <input
                id="coop-direccion"
                name="direccion"
                type="text"
                autoComplete="street-address"
                required
                value={form.direccion}
                onChange={(e) => setForm({ ...form, direccion: e.target.value })}
                className="gb-input"
              />
            </div>
            <div>
              <label htmlFor="coop-correo" className="gb-label">
                Correo de contacto (opcional)
              </label>
              <input
                id="coop-correo"
                name="correo"
                type="email"
                autoComplete="email"
                value={form.correo}
                onChange={(e) => setForm({ ...form, correo: e.target.value })}
                className="gb-input"
              />
            </div>
            <div>
              <label htmlFor="coop-telefono" className="gb-label">
                Teléfono (opcional)
              </label>
              <input
                id="coop-telefono"
                name="telefono"
                type="tel"
                autoComplete="tel"
                value={form.telefono}
                onChange={(e) => setForm({ ...form, telefono: e.target.value })}
                className="gb-input tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="coop-clave" className="gb-label">
                Clave de acceso (mín. 8 caracteres)
              </label>
              <input
                id="coop-clave"
                name="clave"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={form.clave}
                onChange={(e) => setForm({ ...form, clave: e.target.value })}
                className="gb-input"
              />
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setShowCreate(false)} className="gb-btn-secondary">
              Cancelar
            </button>
            <button type="submit" disabled={submitting} className="gb-btn-primary">
              {submitting ? 'Registrando...' : 'Registrar cooperativa'}
            </button>
          </div>
        </form>
      )}

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={load} />}

      {loading ? (
        <TableSkeleton label="Cargando cooperativas..." />
      ) : !errorMsg && items.length === 0 ? (
        <EmptyState
          title="No hay cooperativas registradas"
          description="Crea la primera cooperativa para habilitar rutas y ventas."
        />
      ) : (
        <div className="gb-panel overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <caption className="sr-only">Listado de cooperativas registradas y su estado</caption>
            <thead className="bg-surface-50 border-b border-surface-200 text-xs font-semibold text-surface-600">
              <tr>
                <th scope="col" className="p-4">
                  RUC
                </th>
                <th scope="col" className="p-4">
                  Nombre
                </th>
                <th scope="col" className="p-4">
                  Estado
                </th>
                <th scope="col" className="p-4 text-right">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100 tabular-nums">
              {items.map((c) => {
                const meta = ESTADO_META[c.estado];
                const Icon = meta.icon;
                return (
                  <tr key={c.ruc}>
                    <td className="p-4 font-mono whitespace-nowrap">{c.ruc}</td>
                    <td className="p-4 font-semibold text-surface-900">{c.nombre}</td>
                    <td className="p-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold ${meta.className}`}
                      >
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        {meta.label}
                      </span>
                    </td>
                    <td className="p-4 text-right whitespace-nowrap space-x-2">
                      {c.estado !== 'APROBADA' && (
                        <button
                          type="button"
                          onClick={() => void cambiarEstado(c.ruc, 'aprobar')}
                          className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 rounded-lg bg-success-50 border border-success-200 hover:bg-success-100 text-success-800 text-xs font-semibold transition-colors"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          Aprobar
                        </button>
                      )}
                      {c.estado !== 'RECHAZADA' && (
                        <button
                          type="button"
                          onClick={() => void cambiarEstado(c.ruc, 'rechazar')}
                          className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 rounded-lg bg-danger-50 border border-danger-200 hover:bg-danger-100 text-danger-800 text-xs font-semibold transition-colors"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                          Rechazar
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
