import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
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
import { ErrorBanner, PageHeader } from '../components/PageState';
import { PasajeroInicio } from './pasajero/PasajeroInicio';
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

interface CompraRiesgoRow {
  id: number;
  createdAt: string;
  boletoId: number | null;
  pasajeroNombre: string;
  pasajeroCedula: string;
  ruta: string | null;
  pais: string | null;
  ciudad: string | null;
  proveedorRed: string | null;
  asn: number | null;
  riesgoPuntaje: number;
  riesgoNivel: 'BAJO' | 'MEDIO' | 'ALTO';
  senales: string[];
  distanciaGpsIpKm: number | null;
}

const SENAL_LABELS: Record<string, string> = {
  ASN_CENTRO_DATOS: 'Centro de datos/VPN',
  FUERA_DE_ECUADOR: 'Fuera de Ecuador',
  ZONA_HORARIA_DISTINTA: 'Zona horaria distinta',
  GPS_LEJOS_DE_IP: 'GPS lejos de la IP',
  SIN_DATOS_GEO: 'Sin datos',
};

export const Dashboard = () => {
  const { user } = useAuth();
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [riesgos, setRiesgos] = useState<CompraRiesgoRow[]>([]);
  const [riesgosLoading, setRiesgosLoading] = useState(false);
  const [riesgosError, setRiesgosError] = useState<string | null>(null);

  const loadRiesgos = useCallback(async () => {
    if (!user || user.role !== 'ADMIN') return;
    setRiesgosLoading(true);
    setRiesgosError(null);
    try {
      const data = await apiFetch<CompraRiesgoRow[]>('/admin/compras-riesgo?limit=10');
      setRiesgos(data);
    } catch (err) {
      setRiesgosError(
        err instanceof Error ? err.message : 'No se pudo cargar la auditoría geográfica de compras.'
      );
    } finally {
      setRiesgosLoading(false);
    }
  }, [user]);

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
    void loadStats();
    void loadRiesgos();
  }, [loadStats, loadRiesgos]);

  if (!user) return null;
  if (user.role === 'USUARIO') return <PasajeroInicio />;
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
      <PageHeader
        title={`Panel operativo · ${user.name}`}
        subtitle={
          isCoop
            ? 'Prioridad operativa: ocupación de salidas, rutas activas e ingresos netos.'
            : 'Métricas consolidadas en tiempo real (excluye boletos cancelados).'
        }
        actions={
          <button
            type="button"
            onClick={loadStats}
            disabled={loading}
            className="gb-btn-secondary text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
            Actualizar
          </button>
        }
      />

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={loadStats} />}

      {loading && !stats ? (
        <div
          role="status"
          aria-live="polite"
          className="gb-panel grid [grid-template-columns:repeat(auto-fit,minmax(190px,1fr))] divide-y sm:divide-y-0 sm:divide-x divide-surface-200"
        >
          <span className="sr-only">Cargando indicadores...</span>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="p-5 space-y-2.5">
              <div className="h-4 w-28 gb-skeleton" />
              <div className="h-7 w-24 gb-skeleton" />
              <div className="h-3 w-32 gb-skeleton" />
            </div>
          ))}
        </div>
      ) : (
        <section
          aria-label="Indicadores principales"
          className="gb-panel grid [grid-template-columns:repeat(auto-fit,minmax(190px,1fr))] divide-y sm:divide-y-0 sm:divide-x divide-surface-200"
        >
          {kpiCards.map((card) => {
            const Icon = card.icon;
            return (
              <div key={card.label} className="p-5 space-y-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-surface-600 font-semibold flex items-center gap-1.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${card.accent}`} aria-hidden="true" />
                    <span className="truncate">{card.label}</span>
                  </span>
                  {card.trend !== undefined && card.trend !== null && (
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-md tabular-nums ${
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
                <div
                  className={`text-2xl font-black truncate tabular-nums ${
                    card.accent === 'text-success-700' ? 'text-success-800' : 'text-surface-900'
                  }`}
                >
                  {card.value}
                </div>
                <div className="text-xs text-surface-600 tabular-nums">{card.helper}</div>
              </div>
            );
          })}
        </section>
      )}

      {stats && stats.totalViajes === 0 && (
        <div className="bg-brand-50 border border-brand-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-bold text-brand-950">Aún no hay ventas registradas</h2>
            <p className="text-sm text-brand-900">
              Crea un horario de salida o publica una nueva ruta para empezar a recibir reservas de pasajeros.
            </p>
          </div>
          <Link to="/dashboard/horarios" className="gb-btn-primary">
            <CalendarPlus className="w-4 h-4" aria-hidden="true" />
            Crear un horario
          </Link>
        </div>
      )}

      {stats && (
        <section className="gb-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-surface-900">Próximas salidas</h2>
              <p className="text-xs text-surface-600">Monitoreo operativo de ocupación antes de despacho.</p>
            </div>
            <Link
              to="/dashboard/horarios"
              className="text-xs font-semibold text-brand-700 hover:underline inline-flex items-center gap-1"
            >
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              Gestionar horarios
            </Link>
          </div>

          {stats.proximasSalidas.length === 0 ? (
            <div className="py-6 text-center text-sm text-surface-600">
              No hay salidas activas próximas.{' '}
              <Link to="/dashboard/horarios" className="font-semibold text-brand-700 hover:underline">
                Crear un horario
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <caption className="sr-only">Próximas salidas programadas y su ocupación</caption>
                <thead>
                  <tr className="border-b border-surface-200 text-xs font-semibold text-surface-600">
                    <th scope="col" className="py-2.5 pr-4">
                      Salida
                    </th>
                    <th scope="col" className="py-2.5 pr-4">
                      Ruta
                    </th>
                    {!isCoop && (
                      <th scope="col" className="py-2.5 pr-4">
                        Cooperativa
                      </th>
                    )}
                    <th scope="col" className="py-2.5 pr-4">
                      Unidad
                    </th>
                    <th scope="col" className="py-2.5 text-right">
                      Ocupación
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-100 tabular-nums">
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
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-md ${
                            s.ocupacionPct >= 80
                              ? 'bg-warning-100 text-warning-900 border border-warning-300'
                              : 'bg-brand-50 text-brand-800 border border-brand-200'
                          }`}
                        >
                          {s.ocupados}/{s.capacidad} ({s.ocupacionPct}%)
                          {s.ocupacionPct >= 80 && <span>· Alta</span>}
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

      {stats && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <figure className="gb-panel p-5 space-y-3 min-w-0">
            <figcaption className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-surface-900">Ventas por día (últimos 7 días)</h2>
                <p className="text-xs text-surface-600 tabular-nums">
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

          <figure className="gb-panel p-5 space-y-4 min-w-0">
            <figcaption className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-surface-900">Ocupación por ruta</h2>
                <p className="text-xs text-surface-600">
                  Asientos vendidos sobre capacidad programada en próximas salidas.
                </p>
              </div>
            </figcaption>

            {stats.ocupacionPorRuta.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-sm text-surface-600">No hay salidas próximas programadas.</p>
                <Link
                  to="/dashboard/horarios"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"
                >
                  Programar salidas ahora
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {stats.ocupacionPorRuta.map((item) => {
                  const ratio = Math.min(100, Math.max(0, item.ocupacionPct)) / 100;
                  return (
                    <div key={item.ruta} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-semibold text-surface-800 gap-2 tabular-nums">
                        <span className="truncate">{item.ruta}</span>
                        <span className="shrink-0 text-surface-700">
                          {item.ocupados}/{item.capacidad} ({item.ocupacionPct}%)
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-surface-100 overflow-hidden">
                        <div
                          className="h-full w-full rounded-full bg-brand-600 origin-left transition-transform duration-300 motion-reduce:transition-none"
                          style={{ transform: `scaleX(${ratio})` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </figure>
        </div>
      )}

      {!isCoop && (
        <section className="gb-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-surface-900">Compras con señales de riesgo</h2>
              <p className="text-xs text-surface-600">
                Solo compras con riesgo MEDIO o ALTO (informativo: las compras no se bloquean).
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadRiesgos()}
              disabled={riesgosLoading}
              className="gb-btn-secondary text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${riesgosLoading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
              Actualizar registro
            </button>
          </div>

          {riesgosError ? (
            <ErrorBanner message={riesgosError} onRetry={() => void loadRiesgos()} />
          ) : riesgosLoading && riesgos.length === 0 ? (
            <div role="status" aria-live="polite" className="space-y-2 py-2">
              <span className="sr-only">Cargando auditoría geográfica...</span>
              <div className="h-10 w-full gb-skeleton" />
              <div className="h-10 w-full gb-skeleton" />
            </div>
          ) : riesgos.length === 0 ? (
            <p className="text-sm text-surface-600 py-4 text-center">
              Aún no hay compras registradas con riesgo medio o alto.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <caption className="sr-only">Auditoría geográfica reciente de compras de boletos</caption>
                <thead>
                  <tr className="border-b border-surface-200 text-xs font-semibold text-surface-600">
                    <th scope="col" className="py-2.5 pr-4">Fecha</th>
                    <th scope="col" className="py-2.5 pr-4">Pasajero</th>
                    <th scope="col" className="py-2.5 pr-4">Ruta</th>
                    <th scope="col" className="py-2.5 pr-4">Ubicación</th>
                    <th scope="col" className="py-2.5 pr-4">Proveedor de red</th>
                    <th scope="col" className="py-2.5 pr-4">Nivel</th>
                    <th scope="col" className="py-2.5">Señales</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-100 tabular-nums">
                  {riesgos.map((r) => {
                    const fechaDia = r.createdAt.slice(0, 10);
                    const ubicacionTexto = [r.ciudad, r.pais].filter(Boolean).join(', ') || 'Sin datos';
                    const redTexto = r.proveedorRed
                      ? r.asn
                        ? `${r.proveedorRed} (AS${r.asn})`
                        : r.proveedorRed
                      : r.asn
                        ? `AS${r.asn}`
                        : '—';
                    const badgeClass =
                      r.riesgoNivel === 'ALTO'
                        ? 'bg-warning-100 text-warning-900 border border-warning-300'
                        : r.riesgoNivel === 'MEDIO'
                          ? 'bg-brand-50 text-brand-800 border border-brand-200'
                          : 'bg-surface-100 text-surface-700 border border-surface-300';
                    return (
                      <tr key={r.id}>
                        <td className="py-3 pr-4 whitespace-nowrap text-surface-800">
                          {formatTripDateShort(fechaDia)}
                        </td>
                        <td className="py-3 pr-4 text-surface-900">
                          <div className="font-semibold">{r.pasajeroNombre}</div>
                          <div className="text-xs text-surface-600">{r.pasajeroCedula}</div>
                        </td>
                        <td className="py-3 pr-4 text-surface-700">{r.ruta || '—'}</td>
                        <td className="py-3 pr-4 text-surface-700 whitespace-nowrap">{ubicacionTexto}</td>
                        <td className="py-3 pr-4 text-surface-700">{redTexto}</td>
                        <td className="py-3 pr-4 whitespace-nowrap">
                          <span className={`inline-flex items-center text-xs font-bold px-2 py-0.5 rounded-md ${badgeClass}`}>
                            {r.riesgoNivel} ({r.riesgoPuntaje})
                          </span>
                        </td>
                        <td className="py-3 text-xs text-surface-700">
                          {r.senales.length > 0
                            ? r.senales.map((s) => SENAL_LABELS[s] || s).join(', ')
                            : 'Sin alertas'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
