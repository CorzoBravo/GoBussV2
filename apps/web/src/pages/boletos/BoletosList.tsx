import { useEffect, useState } from 'react';
import { Calendar, MapPin, Search } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, getLocalTodayIso } from '../../services/api';
import { AsientosModal } from './AsientosModal';

interface Ciudad {
  id: number;
  nombre: string;
}

interface HorarioDisponible {
  idHorario: number;
  fecha: string;
  horaSalida: string;
  precio: number;
  cooperativaNombre: string;
  unidad: { numero: number; placa: string };
  origen: { nombre: string };
  destino: { nombre: string };
  asientosDisponibles: number;
}

export const BoletosList = () => {
  const today = getLocalTodayIso();
  const [ciudades, setCiudades] = useState<Ciudad[]>([]);
  const [origenId, setOrigenId] = useState('');
  const [destinoId, setDestinoId] = useState('');
  const [fecha, setFecha] = useState(today);
  const [horaMin, setHoraMin] = useState('');
  const [buscado, setBuscado] = useState(false);
  const [horarios, setHorarios] = useState<HorarioDisponible[]>([]);
  const [selectedHorario, setSelectedHorario] = useState<number | null>(null);

  useEffect(() => {
    apiFetch<Ciudad[]>('/rutas/ciudades')
      .then((c) => {
        setCiudades(c);
        if (c.length >= 2) {
          setOrigenId(String(c[0].id));
          setDestinoId(String(c[1].id));
        }
      })
      .catch(() => {});
  }, []);

  const buscar = async (e: React.FormEvent) => {
    e.preventDefault();
    setBuscado(true);
    try {
      const horaQuery = horaMin ? `&horaMin=${encodeURIComponent(horaMin)}` : '';
      const res = await apiFetch<HorarioDisponible[]>(
        `/horarios/search?fecha=${fecha}&origenId=${origenId}&destinoId=${destinoId}${horaQuery}`
      );
      setHorarios(res);
    } catch {
      toast.error('Error al buscar viajes');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-2xl border border-surface-200 shadow-sm space-y-4">
        <h1 className="text-2xl font-bold text-surface-900">Comprar Boletos</h1>
        <form onSubmit={buscar} className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <select value={origenId} onChange={(e) => setOrigenId(e.target.value)} className="rounded-xl border border-surface-300 px-3 py-2 text-sm">
            {ciudades.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
          <select value={destinoId} onChange={(e) => setDestinoId(e.target.value)} className="rounded-xl border border-surface-300 px-3 py-2 text-sm">
            {ciudades.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
          <input type="date" min={today} value={fecha} onChange={(e) => setFecha(e.target.value)} className="rounded-xl border border-surface-300 px-3 py-2 text-sm" />
          <input type="time" aria-label="Hora desde" value={horaMin} onChange={(e) => setHoraMin(e.target.value)} className="rounded-xl border border-surface-300 px-3 py-2 text-sm" />
          <button type="submit" className="rounded-xl bg-brand-600 text-white font-bold text-sm flex items-center justify-center gap-2 py-2">
            <Search className="w-4 h-4" /> Buscar
          </button>
        </form>
      </div>

      {buscado && horarios.length === 0 ? (
        <div className="bg-white p-8 rounded-2xl border border-surface-200 text-center text-sm text-surface-500">
          No quedan salidas disponibles posteriores a la hora actual para esta ruta y fecha.
        </div>
      ) : (
        <div className="grid gap-4">
        {horarios.map((h) => (
          <div key={h.idHorario} className="bg-white p-5 rounded-2xl border border-surface-200 flex items-center justify-between">
            <div className="space-y-1">
              <div className="text-xs font-bold text-brand-600">{h.cooperativaNombre}</div>
              <div className="font-bold text-surface-900 flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-brand-500" /> {h.origen.nombre} → {h.destino.nombre}
              </div>
              <div className="text-xs text-surface-500 flex items-center gap-3">
                <span className="flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> {h.fecha} {h.horaSalida}</span>
                <span>Bus #{h.unidad.numero} ({h.unidad.placa})</span>
                <span className="text-success-700 font-semibold">{h.asientosDisponibles} libres</span>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-xl font-black text-brand-700">${h.precio.toFixed(2)}</div>
              <button
                onClick={() => setSelectedHorario(h.idHorario)}
                className="px-4 py-2 rounded-xl bg-brand-600 text-white text-sm font-bold"
              >
                Seleccionar Asientos
              </button>
            </div>
          </div>
        ))}
        </div>
      )}

      {selectedHorario && (
        <AsientosModal isOpen={true} horarioId={selectedHorario} onClose={() => setSelectedHorario(null)} />
      )}
    </div>
  );
};
