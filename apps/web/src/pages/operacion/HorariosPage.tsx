import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, CalendarRange, Clock, Plus, Power, Repeat, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, getLocalTodayIso } from '../../services/api';
import { useCoopRucSelector } from './UnidadesPage';
import { EmptyState, ErrorBanner, PageHeader, TableSkeleton } from '../../components/PageState';
import { formatTripDateShort } from '../../utils/format';

interface TramoDia {
  horaSalida: string;
  rutaFinalId: string;
}

const DIAS_SEMANA = [
  { value: 1, label: 'L', name: 'Lunes' },
  { value: 2, label: 'M', name: 'Martes' },
  { value: 3, label: 'X', name: 'Miércoles' },
  { value: 4, label: 'J', name: 'Jueves' },
  { value: 5, label: 'V', name: 'Viernes' },
  { value: 6, label: 'S', name: 'Sábado' },
  { value: 7, label: 'D', name: 'Domingo' },
];

function addHoursToTime(hhmm: string, hoursToAdd: number): string | null {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  const totalMinutes = h * 60 + m + Math.round(hoursToAdd * 60);
  if (totalMinutes >= 24 * 60) return null;
  const nh = Math.floor(totalMinutes / 60);
  const nm = totalMinutes % 60;
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
}

export const HorariosPage = () => {
  const today = getLocalTodayIso();
  const { ruc, setRuc, coops, isAdmin } = useCoopRucSelector();
  const [horarios, setHorarios] = useState<Array<{
    idHorario: number;
    fecha: string;
    horaSalida: string;
    activo: boolean;
    unidadNumero: number;
    unidadPlaca: string;
    origenNombre: string;
    destinoNombre: string;
    asientosDisponibles: number;
    conductorNombre: string | null;
  }>>([]);
  const [rutas, setRutas] = useState<Array<{ id: number; precio: number; rutaGeneral: { origen: { nombre: string }; destino: { nombre: string } } }>>([]);
  const [unidades, setUnidades] = useState<Array<{ id: number; numero: number; placa: string }>>([]);
  const [conductores, setConductores] = useState<Array<{ cedula: string; nombre: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [rutaFinalId, setRutaFinalId] = useState('');
  const [unidadId, setUnidadId] = useState('');
  const [conductorCedula, setConductorCedula] = useState('');
  const [fecha, setFecha] = useState(today);
  const [modoSucesivo, setModoSucesivo] = useState(true);
  const [tramos, setTramos] = useState<TramoDia[]>([
    { horaSalida: '06:00', rutaFinalId: '' },
    { horaSalida: '10:00', rutaFinalId: '' },
    { horaSalida: '14:00', rutaFinalId: '' },
    { horaSalida: '18:00', rutaFinalId: '' },
  ]);

  const [genInicio, setGenInicio] = useState('06:00');
  const [genCantidad, setGenCantidad] = useState(4);
  const [genIntervalo, setGenIntervalo] = useState(4);
  const [rutaRetornoId, setRutaRetornoId] = useState('');

  const [isRecurrente, setIsRecurrente] = useState(false);
  const [fechaFin, setFechaFin] = useState(today);
  const [diasSemana, setDiasSemana] = useState<number[]>([1, 2, 3, 4, 5]);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    if (!ruc) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [hRes, rRes, uRes, cRes] = await Promise.all([
        apiFetch<{ content: typeof horarios }>(`/horarios/cooperativa/${ruc}?size=50`),
        apiFetch<typeof rutas>(`/rutas/cooperativas/${ruc}`),
        apiFetch<typeof unidades>(`/cooperativas/${ruc}/unidades`),
        apiFetch<typeof conductores>(`/cooperativas/${ruc}/conductores`),
      ]);
      setHorarios(hRes.content);
      setRutas(rRes);
      setUnidades(uRes);
      setConductores(cRes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No pudimos cargar los horarios.');
    } finally {
      setLoading(false);
    }
  }, [ruc]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleDia = (dia: number) => {
    setDiasSemana((prev) =>
      prev.includes(dia) ? prev.filter((d) => d !== dia) : [...prev, dia]
    );
  };

  const generarTurnosSucesivos = () => {
    const generated: TramoDia[] = [];
    for (let i = 0; i < genCantidad; i++) {
      const hora = addHoursToTime(genInicio, i * genIntervalo);
      if (!hora) {
        toast.warning(`Solo cupieron ${generated.length} viajes antes de medianoche.`);
        break;
      }
      const useReturn = Boolean(rutaRetornoId) && i % 2 === 1;
      generated.push({
        horaSalida: hora,
        rutaFinalId: useReturn ? rutaRetornoId : '',
      });
    }
    if (generated.length > 0) {
      setTramos(generated);
    }
  };

  const diasEnRango = useMemo(() => {
    if (!isRecurrente) return 1;
    if (!fecha || !fechaFin || fechaFin < fecha || diasSemana.length === 0) return 0;
    let count = 0;
    const cur = new Date(`${fecha}T12:00:00Z`);
    const end = new Date(`${fechaFin}T12:00:00Z`);
    while (cur <= end && count <= 400) {
      const isoDay = cur.getUTCDay() === 0 ? 7 : cur.getUTCDay();
      if (diasSemana.includes(isoDay)) count++;
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return count;
  }, [isRecurrente, fecha, fechaFin, diasSemana]);

  const viajesPorDia = modoSucesivo ? tramos.length : 1;
  const totalEstimado = diasEnRango * viajesPorDia;

  const crear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rutaFinalId || !unidadId || !conductorCedula) {
      toast.error('Selecciona ruta principal, unidad y conductor');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        rutaFinalId: Number(rutaFinalId),
        unidadId: Number(unidadId),
        conductorCedula,
        fecha,
        ...(modoSucesivo
          ? {
              salidasDia: tramos.map((t) => ({
                horaSalida: t.horaSalida,
                rutaFinalId: t.rutaFinalId ? Number(t.rutaFinalId) : Number(rutaFinalId),
              })),
            }
          : { horaSalida: tramos[0]?.horaSalida || '08:00' }),
        isRecurrente,
        ...(isRecurrente ? { fechaFin, diasSemana } : {}),
      };

      const created = await apiFetch<unknown[]>(`/horarios/cooperativa/${ruc}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      toast.success(`${created.length} salida(s) programadas correctamente`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al programar horarios');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleStatus = async (idHorario: number) => {
    try {
      await apiFetch(`/horarios/cooperativa/${ruc}/${idHorario}/toggle-status`, { method: 'PATCH' });
      await load();
    } catch {
      toast.error('No se pudo cambiar el estado del horario');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Horarios de salida"
        subtitle="Programa múltiples viajes sucesivos por unidad en el mismo día o repítelos por semana."
        actions={
          isAdmin && (
            <div className="min-w-[220px]">
              <label htmlFor="horarios-coop" className="gb-label">
                Cooperativa
              </label>
              <select
                id="horarios-coop"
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

      <form onSubmit={crear} aria-labelledby="horarios-form-title" className="gb-panel p-6 space-y-5">
        <h2 id="horarios-form-title" className="font-bold text-surface-900">
          Programar salidas
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label htmlFor="horario-ruta" className="gb-label">
              Ruta principal
            </label>
            <select
              id="horario-ruta"
              required
              value={rutaFinalId}
              onChange={(e) => setRutaFinalId(e.target.value)}
              className="gb-input"
            >
              <option value="">Seleccionar ruta...</option>
              {rutas.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.rutaGeneral.origen.nombre} → {r.rutaGeneral.destino.nombre} (${r.precio})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="horario-unidad" className="gb-label">
              Unidad
            </label>
            <select
              id="horario-unidad"
              required
              value={unidadId}
              onChange={(e) => setUnidadId(e.target.value)}
              className="gb-input"
            >
              <option value="">Seleccionar unidad...</option>
              {unidades.map((u) => (
                <option key={u.id} value={u.id}>
                  #{u.numero} ({u.placa})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="horario-conductor" className="gb-label">
              Conductor
            </label>
            <select
              id="horario-conductor"
              required
              value={conductorCedula}
              onChange={(e) => setConductorCedula(e.target.value)}
              className="gb-input"
            >
              <option value="">Seleccionar conductor...</option>
              {conductores.map((c) => (
                <option key={c.cedula} value={c.cedula}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="horario-fecha" className="gb-label">
              {isRecurrente ? 'Fecha inicial' : 'Fecha de salida'}
            </label>
            <input
              id="horario-fecha"
              required
              type="date"
              min={today}
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="gb-input tabular-nums"
            />
          </div>
        </div>

        <div className="border-t border-surface-200 pt-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label htmlFor="horario-modo-sucesivo" className="flex items-center gap-2 text-sm font-semibold text-surface-900 cursor-pointer">
              <input
                id="horario-modo-sucesivo"
                type="checkbox"
                checked={modoSucesivo}
                onChange={(e) => setModoSucesivo(e.target.checked)}
                className="w-4 h-4 rounded text-brand-600"
              />
              <Clock className="w-4 h-4 text-brand-700" aria-hidden="true" />
              Múltiples salidas sucesivas en el mismo día
            </label>
            {modoSucesivo && (
              <button
                type="button"
                onClick={() => setTramos((prev) => [...prev, { horaSalida: '20:00', rutaFinalId: '' }])}
                disabled={tramos.length >= 12}
                className="gb-btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Agregar hora
              </button>
            )}
          </div>

          {!modoSucesivo ? (
            <div className="max-w-xs">
              <label htmlFor="horario-hora-unica" className="gb-label">
                Hora de salida
              </label>
              <input
                id="horario-hora-unica"
                type="time"
                required
                value={tramos[0]?.horaSalida || '08:00'}
                onChange={(e) => setTramos([{ horaSalida: e.target.value, rutaFinalId: '' }])}
                className="gb-input tabular-nums"
              />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 items-end bg-surface-50 p-3.5 rounded-xl border border-surface-200">
                <div>
                  <label htmlFor="gen-inicio" className="gb-label">
                    Inicio
                  </label>
                  <input
                    id="gen-inicio"
                    type="time"
                    value={genInicio}
                    onChange={(e) => setGenInicio(e.target.value)}
                    className="gb-input min-h-[38px] text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="gen-cantidad" className="gb-label">
                    Viajes por día
                  </label>
                  <input
                    id="gen-cantidad"
                    type="number"
                    min={1}
                    max={12}
                    value={genCantidad}
                    onChange={(e) => setGenCantidad(Number(e.target.value))}
                    className="gb-input min-h-[38px] text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="gen-intervalo" className="gb-label">
                    Cada (horas)
                  </label>
                  <input
                    id="gen-intervalo"
                    type="number"
                    min={0.5}
                    max={12}
                    step={0.5}
                    value={genIntervalo}
                    onChange={(e) => setGenIntervalo(Number(e.target.value))}
                    className="gb-input min-h-[38px] text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="gen-retorno" className="gb-label">
                    Alternar retorno
                  </label>
                  <select
                    id="gen-retorno"
                    value={rutaRetornoId}
                    onChange={(e) => setRutaRetornoId(e.target.value)}
                    className="gb-input min-h-[38px] text-xs"
                  >
                    <option value="">Misma ruta</option>
                    {rutas.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.rutaGeneral.origen.nombre} → {r.rutaGeneral.destino.nombre}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={generarTurnosSucesivos}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-surface-900 hover:bg-surface-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <CalendarRange className="w-3.5 h-3.5" aria-hidden="true" />
                  Generar turnos
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {tramos.map((t, idx) => (
                  <div key={idx} className="bg-surface-50 p-3 rounded-xl border border-surface-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-brand-800 tabular-nums">Viaje #{idx + 1}</span>
                      {tramos.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Eliminar viaje #${idx + 1}`}
                          onClick={() => setTramos((prev) => prev.filter((_, i) => i !== idx))}
                          className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded text-danger-600 hover:bg-danger-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <input
                      type="time"
                      required
                      aria-label={`Hora de salida viaje #${idx + 1}`}
                      value={t.horaSalida}
                      onChange={(e) =>
                        setTramos((prev) => prev.map((item, i) => (i === idx ? { ...item, horaSalida: e.target.value } : item)))
                      }
                      className="gb-input min-h-[36px] text-xs font-semibold tabular-nums"
                    />
                    <select
                      aria-label={`Ruta viaje #${idx + 1}`}
                      value={t.rutaFinalId}
                      onChange={(e) =>
                        setTramos((prev) => prev.map((item, i) => (i === idx ? { ...item, rutaFinalId: e.target.value } : item)))
                      }
                      className="gb-input min-h-[36px] text-xs text-surface-700"
                    >
                      <option value="">Usar ruta principal</option>
                      {rutas.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.rutaGeneral.origen.nombre} → {r.rutaGeneral.destino.nombre}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-surface-200 pt-5 space-y-3">
          <label htmlFor="horario-recurrente" className="flex items-center gap-2 text-sm font-semibold text-surface-900 cursor-pointer">
            <input
              id="horario-recurrente"
              type="checkbox"
              checked={isRecurrente}
              onChange={(e) => setIsRecurrente(e.target.checked)}
              className="w-4 h-4 rounded text-brand-600"
            />
            <Repeat className="w-4 h-4 text-brand-700" aria-hidden="true" />
            Repetir este patrón en un rango de fechas (horario recurrente)
          </label>

          {isRecurrente && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div>
                <span className="gb-label mb-2">Días de la semana</span>
                <div className="flex flex-wrap gap-2">
                  {DIAS_SEMANA.map((d) => {
                    const active = diasSemana.includes(d.value);
                    return (
                      <button
                        key={d.value}
                        type="button"
                        aria-pressed={active}
                        aria-label={d.name}
                        onClick={() => toggleDia(d.value)}
                        className={`min-w-[40px] min-h-[40px] rounded-lg text-xs font-bold transition-colors ${
                          active
                            ? 'bg-brand-600 text-white'
                            : 'bg-white border border-surface-300 text-surface-700 hover:bg-surface-100'
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label htmlFor="horario-fecha-fin" className="gb-label inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                  Repetir hasta
                </label>
                <input
                  id="horario-fecha-fin"
                  type="date"
                  required={isRecurrente}
                  min={fecha}
                  value={fechaFin}
                  onChange={(e) => setFechaFin(e.target.value)}
                  className="gb-input tabular-nums"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-surface-200">
          <div className="text-xs font-semibold text-surface-700 tabular-nums">
            Resumen: se programarán <strong className="text-brand-700">{totalEstimado} salida(s)</strong> ({diasEnRango} día(s) × {viajesPorDia} viaje(s)/día)
          </div>
          <button
            type="submit"
            disabled={submitting || totalEstimado === 0}
            className="gb-btn-primary px-6"
          >
            {submitting ? 'Programando...' : 'Programar horarios'}
          </button>
        </div>
      </form>

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={load} />}

      {loading ? (
        <TableSkeleton label="Cargando horarios..." />
      ) : !errorMsg && horarios.length === 0 ? (
        <EmptyState
          title="No hay horarios programados"
          description="Usa el formulario superior para publicar las salidas de la cooperativa."
        />
      ) : (
        <div className="gb-panel overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <caption className="sr-only">Horarios de salida programados</caption>
            <thead className="bg-surface-50 border-b border-surface-200 text-xs font-semibold text-surface-600">
              <tr>
                <th scope="col" className="p-4">
                  Ruta
                </th>
                <th scope="col" className="p-4">
                  Fecha y hora
                </th>
                <th scope="col" className="p-4">
                  Unidad
                </th>
                <th scope="col" className="p-4">
                  Conductor
                </th>
                <th scope="col" className="p-4">
                  Disponibles
                </th>
                <th scope="col" className="p-4 text-right">
                  Estado
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100 tabular-nums">
              {horarios.map((h) => (
                <tr key={h.idHorario} className={!h.activo ? 'bg-surface-50 text-surface-600' : ''}>
                  <td className="p-4 font-semibold text-surface-900">
                    {h.origenNombre} → {h.destinoNombre}
                  </td>
                  <td className="p-4 whitespace-nowrap">
                    {formatTripDateShort(h.fecha)} · <strong>{h.horaSalida}</strong>
                  </td>
                  <td className="p-4 whitespace-nowrap">
                    #{h.unidadNumero} ({h.unidadPlaca})
                  </td>
                  <td className="p-4">{h.conductorNombre || '—'}</td>
                  <td className="p-4 font-semibold text-brand-700 whitespace-nowrap">
                    {h.asientosDisponibles} libres
                  </td>
                  <td className="p-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => void toggleStatus(h.idHorario)}
                      className={`inline-flex items-center gap-1 min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                        h.activo
                          ? 'bg-success-50 text-success-800 border border-success-200 hover:bg-success-100'
                          : 'bg-surface-200 text-surface-700 border border-surface-300 hover:bg-surface-300'
                      }`}
                    >
                      <Power className="w-3 h-3" aria-hidden="true" />
                      {h.activo ? 'Activo' : 'Inactivo'}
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
