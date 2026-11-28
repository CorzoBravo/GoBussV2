import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  Bus,
  CalendarPlus,
  Clock,
  DollarSign,
  Percent,
  RefreshCw,
  Ticket,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthProvider';
import { formatCurrencyEC, formatDayMonth, formatTripDateShort } from '../utils/format';

interface VentaDiaria {
  fecha: string;
  ingresos: number;
  boletos: number;
}

interface OcupacionRuta {
  ruta: string;
  ocupados: number;
  capacidad: number;
  ocupacionPct: number;
}

interface ProximaSalida {
  idHorario: number;
  fecha: string;
  horaSalida: string;
  ruta: string;
  cooperativaNombre: string;
  busNumero: number;
  placa: string;
  ocupados: number;
  capacidad: number;
  ocupacionPct: number;
}

interface Stats {
  totalCooperativas: number;
  totalUsuarios: number;
  totalViajes: number;
  totalVentas: number;
  capacidadPromedio: number;
  ventasSemanaActual: number;
  ventasSemanaAnterior: number;
  variacionSemanalPct: number | null;
  boletosSemanaActual: number;
  boletosSemanaAnterior: number;
  ocupacionPromedioPct: number;
  ventasPorDia: VentaDiaria[];
  ocupacionPorRuta: OcupacionRuta[];
  proximasSalidas: ProximaSalida[];
}

export const Dashboard = () => {
  const { user } = useAuth();
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    if (!user || (user.role !== 'ADMIN' && user.role !== 'COOPERATIVA')) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiFetch<Stats>('/admin/dashboard');
      setStats(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudieron cargar las métricas del panel.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  if (!user) return null;
  if (user.role === 'USUARIO') return <Navigate to="/dashboard/boletos" replace />;
  if (user.role === 'CONDUCTOR') return <Navigate to="/dashboard/conductor" replace />;

  const isCoop = user.role === 'COOPERATIVA';

  const chartData = (stats?.ventasPorDia ?? []).map((d) => ({
    ...d,
    diaLabel: formatDayMonth(d.fecha),
  }));

  const kpiCards = isCoop
    ? [
        {
          label: 'Ocupación próximas salidas',
          value: `${stats?.ocupacionPromedioPct ?? 0}%`,
          helper: `${stats?.proximasSalidas.length ?? 0} salidas activas`,
          icon: Percent,
          accent: 'text-brand-700',
        },
        {
          label: 'Ingresos netos',
          value: formatCurrencyEC(stats?.totalVentas ?? 0),
          helper:
            stats?.variacionSemanalPct !== null && stats?.variacionSemanalPct !== undefined
              ? `${stats.variacionSemanalPct >= 0 ? '+' : ''}${stats.variacionSemanalPct}% vs semana anterior`
              : `${stats?.boletosSemanaActual ?? 0} boletos esta semana`,
          trend: stats?.variacionSemanalPct ?? null,
          icon: DollarSign,
          accent: 'text-success-700',
        },
        {
          label: 'Viajes con ventas',
          value: String(stats?.totalViajes ?? 0),
          helper: 'Excluye boletos cancelados',
          icon: Ticket,
          accent: 'text-brand-700',
        },
        {
          label: 'Capacidad promedio flota',
          value: `${stats?.capacidadPromedio ?? 0} asientos`,
          helper: 'Unidades activas',
          icon: Bus,
          accent: 'text-brand-700',
        },
      ]
    : [
        {
          label: 'Cooperativas activas',
          value: String(stats?.totalCooperativas ?? 0),
          helper: 'Operadores habilitados',
          icon: Building2,
          accent: 'text-brand-700',
        },
        {
          label: 'Pasajeros registrados',
          value: String(stats?.totalUsuarios ?? 0),
          helper: 'Cuentas activas',
          icon: Users,
          accent: 'text-brand-700',
        },
        {
          label: 'Viajes con ventas',
          value: String(stats?.totalViajes ?? 0),
          helper: `${stats?.ocupacionPromedioPct ?? 0}% ocupación promedio`,
          icon: Ticket,
          accent: 'text-brand-700',
        },
        {
          label: 'Ingresos netos',
          value: formatCurrencyEC(stats?.totalVentas ?? 0),
          helper:
            stats?.variacionSemanalPct !== null && stats?.variacionSemanalPct !== undefined
              ? `${stats.variacionSemanalPct >= 0 ? '+' : ''}${stats.variacionSemanalPct}% vs semana anterior`
              : `${stats?.boletosSemanaActual ?? 0} boletos esta semana`,
          trend: stats?.variacionSemanalPct ?? null,
          icon: DollarSign,
          accent: 'text-success-700',
        },
        {
          label: 'Capacidad promedio flota',
          value: `${stats?.capacidadPromedio ?? 0} asientos`,
          helper: 'Flota interprovincial activa',
          icon: Bus,
          accent: 'text-brand-700',
        },
      ];

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-surface-900">Panel de control · {user.name}</h1>
          <p className="text-sm text-surface-600">
            {isCoop
              ? 'Prioridad operativa: ocupación de salidas, rutas activas e ingresos netos.'
              : 'Métricas consolidadas en tiempo real (excluye boletos cancelados).'}
          </p>
        </div>
        <button
          type="button"
          onClick={loadStats}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-surface-300 bg-white hover:bg-surface-100 text-xs font-bold text-surface-700 transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Actualizar
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="bg-danger-50 border border-danger-200 text-danger-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 text-sm font-medium">
            <AlertTriangle className="w-5 h-5 text-danger-600 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={loadStats}
            className="px-3.5 py-1.5 rounded-xl bg-white border border-danger-300 text-danger-800 text-xs font-bold hover:bg-danger-100"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Grid auto-fit responsivo: nunca recorta tarjetas a la derecha */}
      {loading && !stats ? (
        <div
          role="status"
          aria-live="polite"
          className="grid [grid-template-columns:repeat(auto-fit,minmax(210px,1fr))] gap-4"
        >
          <span className="sr-only">Cargando indicadores...</span>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-white p-5 rounded-2xl border border-surface-200 animate-pulse space-y-3">
              <div className="h-6 w-6 bg-surface-200 rounded" />
              <div className="h-3 w-28 bg-surface-200 rounded" />
              <div className="h-7 w-24 bg-surface-200 rounded" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid [grid-template-columns:repeat(auto-fit,minmax(210px,1fr))] gap-4">
          {kpiCards.map((card) => {
            const Icon = card.icon;
            return (
              <div key={card.label} className="bg-white p-5 rounded-2xl border border-surface-200 space-y-1.5 min-w-0 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <Icon className={`w-6 h-6 ${card.accent}`} aria-hidden="true" />
                  {card.trend !== undefined && card.trend !== null && (
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full ${
                        card.trend >= 0
                          ? 'bg-success-50 text-success-800 border border-success-200'
                          : 'bg-warning-50 text-warning-900 border border-warning-200'
                      }`}
                    >
                      {card.trend >= 0 ? (
                        <TrendingUp className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <TrendingDown className="w-3 h-3" aria-hidden="true" />
                      )}
                      {card.trend >= 0 ? '+' : ''}
                      {card.trend}%
                    </span>
                  )}
                </div>
                <div className="text-xs text-surface-600 font-semibold">{card.label}</div>
                <div className={`text-2xl font-black truncate ${card.accent === 'text-success-700' ? 'text-success-800' : 'text-surface-900'}`}>
                  {card.value}
                </div>
                <div className="text-xs text-surface-600">{card.helper}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* Estado vacío accionable si aún no hay ventas */}
      {stats && stats.totalViajes === 0 && (
        <div className="bg-brand-50 border border-brand-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-bold text-brand-950">Aún no hay ventas registradas</h2>
            <p className="text-sm text-brand-900">
              Crea un horario de salida o publica una nueva ruta para empezar a recibir reservas de pasajeros.
            </p>
          </div>
          <Link
            to="/dashboard/horarios"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold transition"
          >
            <CalendarPlus className="w-4 h-4" aria-hidden="true" />
            Crear un horario
          </Link>
        </div>
      )}

      {/* Gráficas: Ventas por día + Ocupación por ruta */}
      {stats && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <figure className="bg-white p-5 rounded-2xl border border-surface-200 space-y-3 min-w-0 shadow-sm">
            <figcaption className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-surface-900">Ventas por día (últimos 7 días)</h2>
                <p className="text-xs text-surface-600">
                  Semana actual: {formatCurrencyEC(stats.ventasSemanaActual)} · Anterior:{' '}
                  {formatCurrencyEC(stats.ventasSemanaAnterior)}
                </p>
              </div>
            </figcaption>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                  <XAxis dataKey="diaLabel" tick={{ fontSize: 12, fill: '#44403c' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#44403c' }} tickFormatter={(v) => `$${v}`} width={52} />
                  <Tooltip
                    formatter={(value: number) => [formatCurrencyEC(Number(value)), 'Ingresos']}
                    labelFormatter={(label) => `Fecha: ${label}`}
                  />
                  <Bar dataKey="ingresos" fill="#0284c7" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </figure>

          <figure className="bg-white p-5 rounded-2xl border border-surface-200 space-y-4 min-w-0 shadow-sm">
            <figcaption className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-surface-900">Ocupación por ruta</h2>
                <p className="text-xs text-surface-600">Asientos vendidos sobre capacidad programada en próximas salidas.</p>
              </div>
            </figcaption>

            {stats.ocupacionPorRuta.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-sm text-surface-600">No hay salidas próximas programadas.</p>
                <Link
                  to="/dashboard/horarios"
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-brand-700 hover:underline"
                >
                  Programar salidas ahora
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {stats.ocupacionPorRuta.map((item) => (
                  <div key={item.ruta} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-semibold text-surface-800 gap-2">
                      <span className="truncate">{item.ruta}</span>
                      <span className="shrink-0 text-surface-700">
                        {item.ocupados}/{item.capacidad} ({item.ocupacionPct}%)
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-surface-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-brand-600 transition-all"
                        style={{ width: `${item.ocupacionPct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </figure>
        </div>
      )}

      {/* Próximas salidas (prioridad operativa) */}
      {stats && (
        <section className="bg-white p-5 rounded-2xl border border-surface-200 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-surface-900">Próximas salidas</h2>
              <p className="text-xs text-surface-600">Monitoreo rápido de ocupación antes de despacho.</p>
            </div>
            <Link
              to="/dashboard/horarios"
              className="text-xs font-bold text-brand-700 hover:underline inline-flex items-center gap-1"
            >
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              Gestionar horarios
            </Link>
          </div>

          {stats.proximasSalidas.length === 0 ? (
            <div className="py-6 text-center text-sm text-surface-600">
              No hay salidas activas próximas.{' '}
              <Link to="/dashboard/horarios" className="font-bold text-brand-700 hover:underline">
                Crear un horario
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <caption className="sr-only">Próximas salidas programadas y su ocupación</caption>
                <thead>
                  <tr className="border-b border-surface-200 text-xs font-bold text-surface-700 uppercase">
                    <th scope="col" className="py-2.5 pr-4">Salida</th>
                    <th scope="col" className="py-2.5 pr-4">Ruta</th>
                    {!isCoop && <th scope="col" className="py-2.5 pr-4">Cooperativa</th>}
                    <th scope="col" className="py-2.5 pr-4">Unidad</th>
                    <th scope="col" className="py-2.5 text-right">Ocupación</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-100">
                  {stats.proximasSalidas.map((s) => (
                    <tr key={s.idHorario}>
                      <td className="py-3 pr-4 font-semibold text-surface-900 whitespace-nowrap">
                        {formatTripDateShort(s.fecha)} · {s.horaSalida}
                      </td>
                      <td className="py-3 pr-4 text-surface-800">{s.ruta}</td>
                      {!isCoop && <td className="py-3 pr-4 text-surface-700">{s.cooperativaNombre}</td>}
                      <td className="py-3 pr-4 text-surface-700 whitespace-nowrap">
                        Bus #{s.busNumero} ({s.placa})
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full ${
                            s.ocupacionPct >= 80
                              ? 'bg-warning-100 text-warning-900'
                              : 'bg-brand-50 text-brand-800'
                          }`}
                        >
                          {s.ocupados}/{s.capacidad} ({s.ocupacionPct}%)
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
