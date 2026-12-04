import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Clock, Mail, Plus, RefreshCw, Trash2, X } from 'lucide-react';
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

interface CorreoAutorizado {
  id: number;
  cooperativaRuc: string;
  email: string;
  activo: boolean;
  createdAt: string;
}

interface OutboxItem {
  id: number;
  boletoId: number | null;
  cooperativaRuc: string | null;
  recipientEmail: string;
  recipientName: string;
  subject: string;
  status: 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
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

const OUTBOX_META: Record<OutboxItem['status'], { label: string; className: string; icon: typeof Check }> = {
  SENT: {
    label: 'Enviado',
    className: 'bg-success-50 text-success-800 border border-success-200',
    icon: Check,
  },
  PENDING: {
    label: 'Pendiente',
    className: 'bg-warning-100 text-warning-900 border border-warning-300',
    icon: Clock,
  },
  FAILED: {
    label: 'Fallido',
    className: 'bg-danger-50 text-danger-800 border border-danger-200',
    icon: AlertTriangle,
  },
  SKIPPED: {
    label: 'Omitido',
    className: 'bg-surface-100 text-surface-700 border border-surface-300',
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

  const [selectedCoop, setSelectedCoop] = useState<Cooperativa | null>(null);
  const [allowedEmails, setAllowedEmails] = useState<CorreoAutorizado[]>([]);
  const [loadingEmails, setLoadingEmails] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);
  const emailsDialogRef = useRef<HTMLDialogElement | null>(null);

  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [loadingOutbox, setLoadingOutbox] = useState(true);
  const [retryingId, setRetryingId] = useState<number | null>(null);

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

  const loadOutbox = useCallback(async () => {
    setLoadingOutbox(true);
    try {
      const rows = await apiFetch<OutboxItem[]>('/admin/correos');
      setOutbox(rows);
    } catch {
      setOutbox([]);
    } finally {
      setLoadingOutbox(false);
    }
  }, []);

  useEffect(() => {
    void load();
    void loadOutbox();
  }, [load, loadOutbox]);

  useEffect(() => {
    const dialog = emailsDialogRef.current;
    if (!dialog) return;
    if (selectedCoop && !dialog.open) dialog.showModal();
    else if (!selectedCoop && dialog.open) dialog.close();
  }, [selectedCoop]);

  const openCorreosModal = async (coop: Cooperativa) => {
    setSelectedCoop(coop);
    setNewEmail('');
    setLoadingEmails(true);
    try {
      const rows = await apiFetch<CorreoAutorizado[]>(`/cooperativas/${coop.ruc}/correos-autorizados`);
      setAllowedEmails(rows);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudieron cargar los correos autorizados');
      setAllowedEmails([]);
    } finally {
      setLoadingEmails(false);
    }
  };

  const agregarCorreoAutorizado = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCoop || !newEmail.trim()) return;
    setSavingEmail(true);
    try {
      const created = await apiFetch<CorreoAutorizado>(`/cooperativas/${selectedCoop.ruc}/correos-autorizados`, {
        method: 'POST',
        body: JSON.stringify({ email: newEmail.trim() }),
      });
      setAllowedEmails((prev) =>
        prev.some((x) => x.id === created.id) ? prev : [...prev, created].sort((a, b) => a.email.localeCompare(b.email))
      );
      setNewEmail('');
      toast.success('Correo autorizado agregado');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo agregar el correo');
    } finally {
      setSavingEmail(false);
    }
  };

  const revocarCorreoAutorizado = async (id: number) => {
    if (!selectedCoop) return;
    try {
      await apiFetch(`/cooperativas/${selectedCoop.ruc}/correos-autorizados/${id}`, { method: 'DELETE' });
      setAllowedEmails((prev) => prev.filter((item) => item.id !== id));
      toast.success('Correo revocado');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo revocar el correo');
    }
  };

  const reintentarCorreo = async (id: number) => {
    setRetryingId(id);
    try {
      const outcome = await apiFetch<{ ok: boolean; status: string; error?: string }>(`/admin/correos/${id}/reintentar`, {
        method: 'POST',
      });
      if (outcome.ok) toast.success('Correo reenviado correctamente');
      else toast.error(outcome.error || `Estado actualizado: ${outcome.status}`);
      await loadOutbox();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo reintentar el envío');
    } finally {
      setRetryingId(null);
    }
  };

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
    <div className="space-y-8">
      <div className="space-y-6">
        <PageHeader
          title="Cooperativas"
          subtitle="Registro, aprobación y correos autorizados por operadora interprovincial."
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
                        <button
                          type="button"
                          onClick={() => void openCorreosModal(c)}
                          className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 rounded-lg bg-white border border-surface-300 hover:bg-surface-100 text-surface-800 text-xs font-semibold transition-colors"
                        >
                          <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                          Correos
                        </button>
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

      <section aria-labelledby="outbox-title" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="outbox-title" className="text-lg font-bold text-surface-900">
              Historial de correos enviados
            </h2>
            <p className="text-xs text-surface-600">
              Registro persistente de boletos enviados y reintentos automáticos cada 5 minutos.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadOutbox()}
            disabled={loadingOutbox}
            className="gb-btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingOutbox ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
            Actualizar historial
          </button>
        </div>

        {loadingOutbox ? (
          <TableSkeleton rows={3} label="Cargando historial de correos..." />
        ) : outbox.length === 0 ? (
          <EmptyState
            title="Sin correos registrados todavía"
            description="Cada boleto emitido registra aquí su envío para asegurar entrega o reintento."
          />
        ) : (
          <div className="gb-panel overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <caption className="sr-only">Historial persistente de envíos de correo</caption>
              <thead className="bg-surface-50 border-b border-surface-200 text-xs font-semibold text-surface-600">
                <tr>
                  <th scope="col" className="p-4">
                    Destinatario
                  </th>
                  <th scope="col" className="p-4">
                    Asunto
                  </th>
                  <th scope="col" className="p-4">
                    Estado
                  </th>
                  <th scope="col" className="p-4">
                    Intentos
                  </th>
                  <th scope="col" className="p-4 text-right">
                    Acción
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-100 tabular-nums">
                {outbox.map((row) => {
                  const meta = OUTBOX_META[row.status];
                  const Icon = meta.icon;
                  const canRetry = row.status === 'PENDING' || row.status === 'FAILED';
                  return (
                    <tr key={row.id}>
                      <td className="p-4">
                        <div className="font-semibold text-surface-900">{row.recipientName}</div>
                        <div className="text-xs text-surface-600">{row.recipientEmail}</div>
                      </td>
                      <td className="p-4 text-surface-800">
                        <div>{row.subject}</div>
                        {row.lastError && <div className="text-xs text-danger-700 mt-0.5">{row.lastError}</div>}
                      </td>
                      <td className="p-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold ${meta.className}`}
                        >
                          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                          {meta.label}
                        </span>
                      </td>
                      <td className="p-4 whitespace-nowrap text-surface-700">
                        {row.attempts}/{row.maxAttempts}
                      </td>
                      <td className="p-4 text-right whitespace-nowrap">
                        {canRetry ? (
                          <button
                            type="button"
                            disabled={retryingId === row.id}
                            onClick={() => void reintentarCorreo(row.id)}
                            className="gb-btn-secondary min-h-[34px] px-3 py-1 text-xs"
                          >
                            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            {retryingId === row.id ? 'Enviando...' : 'Reintentar'}
                          </button>
                        ) : (
                          <span className="text-xs text-surface-500">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <dialog
        ref={emailsDialogRef}
        aria-labelledby="coop-emails-dialog-title"
        onCancel={(e) => {
          e.preventDefault();
          setSelectedCoop(null);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) setSelectedCoop(null);
        }}
        className="rounded-2xl border border-surface-200 bg-white p-6 max-w-lg w-[calc(100%-2rem)] shadow-2xl backdrop:bg-surface-950/60"
      >
        {selectedCoop && (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="coop-emails-dialog-title" className="text-lg font-bold text-surface-900">
                  Correos autorizados · {selectedCoop.nombre}
                </h2>
                <p className="text-xs text-surface-600 mt-1">
                  Si agregas correos aquí, solo esos correos podrán operar el panel de esta cooperativa.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCoop(null)}
                aria-label="Cerrar correos autorizados"
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-surface-600 hover:bg-surface-100"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={agregarCorreoAutorizado} className="flex flex-col sm:flex-row gap-2 sm:items-end">
              <div className="flex-1">
                <label htmlFor="coop-allowed-email" className="gb-label">
                  Correo autorizado
                </label>
                <input
                  id="coop-allowed-email"
                  name="email"
                  type="email"
                  required
                  placeholder="operaciones@cooperativa.ec"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="gb-input"
                />
              </div>
              <button type="submit" disabled={savingEmail} className="gb-btn-primary shrink-0">
                {savingEmail ? 'Agregando...' : 'Autorizar correo'}
              </button>
            </form>

            {loadingEmails ? (
              <div className="h-20 w-full gb-skeleton" />
            ) : allowedEmails.length === 0 ? (
              <p className="text-xs text-surface-600 bg-surface-50 border border-surface-200 rounded-lg p-3">
                Sin restricción de lista blanca: actualmente cualquier sesión válida de esta cooperativa puede ingresar.
              </p>
            ) : (
              <ul className="divide-y divide-surface-200 border border-surface-200 rounded-xl max-h-60 overflow-y-auto">
                {allowedEmails.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                    <span className="font-medium text-surface-900 truncate">{entry.email}</span>
                    <button
                      type="button"
                      onClick={() => void revocarCorreoAutorizado(entry.id)}
                      aria-label={`Revocar acceso a ${entry.email}`}
                      className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg text-danger-700 hover:bg-danger-50"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </dialog>
    </div>
  );
};
