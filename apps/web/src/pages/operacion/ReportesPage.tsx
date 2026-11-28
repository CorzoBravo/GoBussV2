import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { toast } from 'sonner';
import { apiFetch } from '../../services/api';
import { useCoopRucSelector } from './UnidadesPage';

export const ReportesPage = () => {
  const { ruc, setRuc, coops, isAdmin } = useCoopRucSelector();
  const [ventasRuta, setVentasRuta] = useState<Array<{ ruta: string; boletos: number; ingresos: number }>>([]);

  useEffect(() => {
    if (!ruc) return;
    apiFetch<typeof ventasRuta>(`/cooperativas/${ruc}/reportes/ventas-ruta`)
      .then(setVentasRuta)
      .catch(() => {});
  }, [ruc]);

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
      toast.error('Error al generar reporte PDF con Typst');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-2xl border border-surface-200 flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold">Reportes Operativos</h1>
          <p className="text-sm text-surface-500">Exportación vectorial PDF con Typst</p>
        </div>
        <div className="flex gap-3">
          {isAdmin && (
            <select value={ruc} onChange={(e) => setRuc(e.target.value)} className="rounded-xl border px-3 py-2 text-sm">
              {coops.map((c) => <option key={c.ruc} value={c.ruc}>{c.nombre}</option>)}
            </select>
          )}
          <button onClick={descargarPdf} disabled={!ruc} className="px-4 py-2 rounded-xl bg-brand-600 text-white text-sm font-bold flex items-center gap-2">
            <Download className="w-4 h-4" /> Exportar PDF (Typst)
          </button>
        </div>
      </div>

      <div className="bg-white p-6 rounded-2xl border border-surface-200 h-80">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={ventasRuta}>
            <XAxis dataKey="ruta" />
            <YAxis />
            <Tooltip />
            <Bar dataKey="ingresos" fill="#0284c7" radius={[8, 8, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
