import { useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, Plus, Power, Repeat, Trash2, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, getLocalTodayIso } from '../../services/api';
import { useCoopRucSelector } from './UnidadesPage';

interface TramoDia {
  horaSalida: string;
  rutaFinalId: string;
}

const DIAS_SEMANA = [
  { value: 1, label: 'L' },
  { value: 2, label: 'M' },
  { value: 3, label: 'X' },
  { value: 4, label: 'J' },
  { value: 5, label: 'V' },
  { value: 6, label: 'S' },
  { value: 7, label: 'D' },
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

  // Generador automático de turnos sucesivos en el día
  const [genInicio, setGenInicio] = useState('06:00');
  const [genCantidad, setGenCantidad] = useState(4);
  const [genIntervalo, setGenIntervalo] = useState(4);
  const [rutaRetornoId, setRutaRetornoId] = useState('');

  // Recurrencia semanal
  const [isRecurrente, setIsRecurrente] = useState(false);
  const [fechaFin, setFechaFin] = useState(today);
  const [diasSemana, setDiasSemana] = useState<number[]>([1, 2, 3, 4, 5]);
  const [submitting, setSubmitting] = useState(false);

  const load = () => {
    if (!ruc) return;
    apiFetch<{ content: typeof horarios }>(`/horarios/cooperativa/${ruc}?size=50`)
      .then((r) => setHorarios(r.content))
      .catch(() => {});
    apiFetch<typeof rutas>(`/rutas/cooperativas/${ruc}`).then(setRutas).catch(() => {});
    apiFetch<typeof unidades>(`/cooperativas/${ruc}/unidades`).then(setUnidades).catch(() => {});
    apiFetch<typeof conductores>(`/cooperativas/${ruc}/conductores`).then(setConductores).catch(() => {});
  };

  useEffect(() => {
    load();
  }, [ruc]);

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
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al programar horarios');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleStatus = async (idHorario: number) => {
    try {
      await apiFetch(`/horarios/cooperativa/${ruc}/${idHorario}/toggle-status`, { method: 'PATCH' });
      load();
    } catch {
      toast.error('No se pudo cambiar el estado del horario');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-2xl border border-surface-200 flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold">Horarios de Salida</h1>
          <p className="text-sm text-surface-500">
            Programa múltiples viajes sucesivos por unidad en el mismo día y/o repítelos por semana.
          </p>
        </div>
        {isAdmin && (
          <select value={ruc} onChange={(e) => setRuc(e.target.value)} className="rounded-xl border px-3 py-2 text-sm">
            {coops.map((c) => <option key={c.ruc} value={c.ruc}>{c.nombre}</option>)}
          </select>
        )}
      </div>

      <form onSubmit={crear} className="bg-white p-6 rounded-2xl border border-surface-200 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-bold text-surface-500 uppercase mb-1">Ruta principal</label>
            <select required value={rutaFinalId} onChange={(e) => setRutaFinalId(e.target.value)} className="w-full rounded-xl border border-surface-300 px-3 py-2 text-sm">
              <option value="">Seleccionar ruta...</option>
              {rutas.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.rutaGeneral.origen.nombre} → {r.rutaGeneral.destino.nombre} (${r.precio})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-surface-500 uppercase mb-1">Unidad</label>
            <select required value={unidadId} onChange={(e) => setUnidadId(e.target.value)} className="w-full rounded-xl border border-surface-300 px-3 py-2 text-sm">
              <option value="">Seleccionar unidad...</option>
              {unidades.map((u) => (
                <option key={u.id} value={u.id}>#{u.numero} ({u.placa})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-surface-500 uppercase mb-1">Conductor</label>
            <select required value={conductorCedula} onChange={(e) => setConductorCedula(e.target.value)} className="w-full rounded-xl border border-surface-300 px-3 py-2 text-sm">
              <option value="">Seleccionar conductor...</option>
              {conductores.map((c) => (
                <option key={c.cedula} value={c.cedula}>{c.nombre}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-surface-500 uppercase mb-1">
              {isRecurrente ? 'Fecha inicial' : 'Fecha de salida'}
            </label>
            <input required type="date" min={today} value={fecha} onChange={(e) => setFecha(e.target.value)} className="w-full rounded-xl border border-surface-300 px-3 py-2 text-sm" />
          </div>
        </div>

        {/* Salidas en el mismo día (única o sucesivas) */}
        <div className="p-4 rounded-2xl bg-surface-50 border border-surface-200 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm font-bold text-surface-800 cursor-pointer">
              <input
                type="checkbox"
                checked={modoSucesivo}
                onChange={(e) => setModoSucesivo(e.target.checked)}
                className="w-4 h-4 rounded text-brand-600"
              />
              <Clock className="w-4 h-4 text-brand-600" />
              Múltiples salidas sucesivas en el mismo día (ej. 4 viajes/día)
            </label>
            {modoSucesivo && (
              <button
                type="button"
                onClick={() => setTramos((prev) => [...prev, { horaSalida: '20:00', rutaFinalId: '' }])}
                disabled={tramos.length >= 12}
                className="px-3 py-1.5 rounded-xl bg-white border border-surface-300 text-xs font-bold flex items-center gap-1 hover:border-brand-500"
              >
                <Plus className="w-3.5 h-3.5" /> Agregar hora
              </button>
            )}
          </div>

          {!modoSucesivo ? (
            <div className="max-w-xs">
              <label className="block text-xs font-bold text-surface-500 uppercase mb-1">Hora de salida</label>
              <input
                type="time"
                required
                value={tramos[0]?.horaSalida || '08:00'}
                onChange={(e) => setTramos([{ horaSalida: e.target.value, rutaFinalId: '' }])}
                className="w-full rounded-xl border border-surface-300 bg-white px-3 py-2 text-sm"
              />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 items-end bg-white p-3 rounded-xl border border-surface-200">
                <div>
                  <label className="block text-[11px] font-bold text-surface-500 uppercase mb-1">Inicio</label>
                  <input type="time" value={genInicio} onChange={(e) => setGenInicio(e.target.value)} className="w-full rounded-lg border border-surface-300 px-2.5 py-1.5 text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-surface-500 uppercase mb-1">Viajes/día</label>
                  <input type="number" min={1} max={12} value={genCantidad} onChange={(e) => setGenCantidad(Number(e.target.value))} className="w-full rounded-lg border border-surface-300 px-2.5 py-1.5 text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-surface-500 uppercase mb-1">Cada (horas)</label>
                  <input type="number" min={0.5} max={12} step={0.5} value={genIntervalo} onChange={(e) => setGenIntervalo(Number(e.target.value))} className="w-full rounded-lg border border-surface-300 px-2.5 py-1.5 text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-surface-500 uppercase mb-1">Alternar retorno (opc.)</label>
                  <select value={rutaRetornoId} onChange={(e) => setRutaRetornoId(e.target.value)} className="w-full rounded-lg border border-surface-300 px-2 py-1.5 text-xs">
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
                  className="py-1.5 px-3 rounded-lg bg-surface-900 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Wand2 className="w-3.5 h-3.5" /> Autogenerar
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {tramos.map((t, idx) => (
                  <div key={idx} className="bg-white p-3 rounded-xl border border-surface-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-brand-700">Viaje #{idx + 1}</span>
                      {tramos.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setTramos((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-danger-500 hover:text-danger-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <input
                      type="time"
                      required
                      value={t.horaSalida}
                      onChange={(e) =>
                        setTramos((prev) => prev.map((item, i) => (i === idx ? { ...item, horaSalida: e.target.value } : item)))
                      }
                      className="w-full rounded-lg border border-surface-300 px-2.5 py-1.5 text-xs font-semibold"
                    />
                    <select
                      value={t.rutaFinalId}
                      onChange={(e) =>
                        setTramos((prev) => prev.map((item, i) => (i === idx ? { ...item, rutaFinalId: e.target.value } : item)))
                      }
                      className="w-full rounded-lg border border-surface-200 px-2 py-1 text-[11px] text-surface-600"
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

        {/* Recurrencia por días de la semana */}
        <div className="p-4 rounded-2xl bg-surface-50 border border-surface-200 space-y-3">
          <label className="flex items-center gap-2 text-sm font-bold text-surface-800 cursor-pointer">
            <input
              type="checkbox"
              checked={isRecurrente}
              onChange={(e) => setIsRecurrente(e.target.checked)}
              className="w-4 h-4 rounded text-brand-600"
            />
            <Repeat className="w-4 h-4 text-brand-600" />
            Repetir este patrón en un rango de fechas (horario recurrente)
          </label>

          {isRecurrente && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div>
                <span className="block text-xs font-bold text-surface-500 uppercase mb-2">Días de la semana</span>
                <div className="flex flex-wrap gap-2">
                  {DIAS_SEMANA.map((d) => (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() => toggleDia(d.value)}
                      className={`w-9 h-9 rounded-full text-xs font-bold transition ${
                        diasSemana.includes(d.value)
                          ? 'bg-brand-600 text-white shadow-sm'
                          : 'bg-white border border-surface-300 text-surface-600'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-surface-500 uppercase mb-1 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" /> Repetir hasta (Fecha Fin)
                </label>
                <input
                  type="date"
                  required={isRecurrente}
                  min={fecha}
                  value={fechaFin}
                  onChange={(e) => setFechaFin(e.target.value)}
                  className="w-full rounded-xl border border-surface-300 bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="text-xs font-semibold text-surface-600">
            Resumen: se programarán <strong className="text-brand-700">{totalEstimado} salida(s)</strong> ({diasEnRango} día(s) × {viajesPorDia} viaje(s)/día)
          </div>
          <button
            type="submit"
            disabled={submitting || totalEstimado === 0}
            className="px-6 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white font-bold text-sm"
          >
            {submitting ? 'Programando...' : 'Programar Horarios'}
          </button>
        </div>
      </form>

      <div className="bg-white rounded-2xl border border-surface-200 overflow-hidden">
        <table className="w-full text-sm text-left">
          <thead className="bg-surface-50 text-xs uppercase text-surface-500">
            <tr>
              <th className="p-4">Ruta</th>
              <th className="p-4">Fecha / Hora</th>
              <th className="p-4">Unidad</th>
              <th className="p-4">Conductor</th>
              <th className="p-4">Disponibles</th>
              <th className="p-4 text-right">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-100">
            {horarios.map((h) => (
              <tr key={h.idHorario} className={!h.activo ? 'opacity-55 bg-surface-50' : ''}>
                <td className="p-4 font-semibold">{h.origenNombre} → {h.destinoNombre}</td>
                <td className="p-4">{h.fecha} · <strong>{h.horaSalida}</strong></td>
                <td className="p-4">#{h.unidadNumero} ({h.unidadPlaca})</td>
                <td className="p-4">{h.conductorNombre || '-'}</td>
                <td className="p-4 font-bold text-brand-700">{h.asientosDisponibles} libres</td>
                <td className="p-4 text-right">
                  <button
                    onClick={() => toggleStatus(h.idHorario)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold ${
                      h.activo ? 'bg-success-100 text-success-700' : 'bg-surface-200 text-surface-600'
                    }`}
                  >
                    <Power className="w-3 h-3" /> {h.activo ? 'Activo' : 'Inactivo'}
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
