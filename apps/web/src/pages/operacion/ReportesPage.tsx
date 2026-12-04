import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import { useCoopRucSelector } from './UnidadesPage';
import { EmptyState, ErrorBanner, PageHeader, TableSkeleton } from '../../components/PageState';
import { formatCurrencyEC } from '../../utils/format';

export const ReportesPage = () => {
  const { ruc, setRuc, coops, isAdmin } = useCoopRucSelector();
  const [ventasRuta, setVentasRuta] = useState<Array<{ ruta: string; boletos: number; ingresos: number }>>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!ruc) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<typeof ventasRuta>(`/cooperativas/${ruc}/reportes/ventas-ruta`);
      setVentasRuta(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No pudimos cargar el reporte de ventas.');
    } finally {
      setLoading(false);
    }
  }, [ruc]);

  useEffect(() => {
    void load();
  }, [load]);

  const descargarPdf = async () => {
    try {
      const blob = await apiFetch<Blob>(`/cooperativas/${ruc}/reportes/ventas-ruta/pdf`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `reporte_ventas_${ruc}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('No se pudo generar el reporte en PDF');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reportes operativos"
        subtitle="Resumen de boletos vendidos e ingresos netos por ruta."
        actions={
          <>
            {isAdmin && (
              <div className="min-w-[220px]">
                <label htmlFor="reportes-coop" className="gb-label">
                  Cooperativa
                </label>
                <select
                  id="reportes-coop"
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
            )}
            <button
              type="button"
              onClick={descargarPdf}
              disabled={!ruc}
              className="gb-btn-primary"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Exportar reporte PDF
            </button>
          </>
        }
      />

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={load} />}

      {loading ? (
        <TableSkeleton label="Cargando reporte de ventas..." />
      ) : !errorMsg && ventasRuta.length === 0 ? (
        <EmptyState
          title="Aún no hay ventas registradas por ruta"
          description="Cuando existan boletos emitidos para esta cooperativa verás el gráfico y el detalle por corredor."
        />
      ) : (
        <div className="space-y-6">
          <figure className="gb-panel p-6 space-y-4">
            <figcaption>
              <h2 className="font-bold text-surface-900">Ingresos por ruta</h2>
              <p className="text-xs text-surface-600">
                Total recaudado por corredor interprovincial (boletos vigentes).
              </p>
            </figcaption>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ventasRuta} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                  <XAxis dataKey="ruta" tick={{ fontSize: 12, fill: '#44403c' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#44403c' }} tickFormatter={(v) => `$${v}`} width={56} />
                  <Tooltip formatter={(value: number) => [formatCurrencyEC(Number(value)), 'Ingresos']} />
                  <Bar dataKey="ingresos" fill="#0284c7" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </figure>

          <div className="gb-panel overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <caption className="sr-only">Detalle de ventas e ingresos por ruta</caption>
              <thead className="bg-surface-50 border-b border-surface-200 text-xs font-semibold text-surface-600">
                <tr>
                  <th scope="col" className="p-4">
                    Ruta
                  </th>
                  <th scope="col" className="p-4 text-right">
                    Boletos vendidos
                  </th>
                  <th scope="col" className="p-4 text-right">
                    Ingresos netos
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-100 tabular-nums">
                {ventasRuta.map((item) => (
                  <tr key={item.ruta}>
                    <td className="p-4 font-semibold text-surface-900">{item.ruta}</td>
                    <td className="p-4 text-right">{item.boletos}</td>
                    <td className="p-4 font-bold text-brand-700 text-right">{formatCurrencyEC(item.ingresos)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
