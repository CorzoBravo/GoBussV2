import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Building2,
  Bus,
  Calendar,
  Clock,
  Mail,
  MapPin,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, getLocalTodayIso } from '../../services/api';
import { useAuth } from '../../context/AuthProvider';
import { AsientosModal } from '../boletos/AsientosModal';
import { formatCurrencyEC, formatDuration, formatTripDateShort } from '../../utils/format';

interface Ciudad {
  id: number;
  nombre: string;
}

interface CooperativaPublica {
  nombre: string;
  direccion: string;
}

interface HorarioPublico {
  idHorario: number;
  fecha: string;
  horaSalida: string;
  horaLlegada?: string;
  llegaDiaSiguiente?: boolean;
  duracionMinutos?: number;
  tipoServicio?: 'VIP Cama' | 'Semi-Cama' | 'Ejecutivo';
  precio: number;
  cooperativaNombre: string;
  unidad: {
    numero: number;
    placa: string;
    marca?: string | null;
    modelo?: string | null;
    capacidad: number;
  };
  origen: { id: number; nombre: string };
  destino: { id: number; nombre: string };
  asientosDisponibles: number;
}

export const Landing = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const today = getLocalTodayIso();

  const [ciudades, setCiudades] = useState<Ciudad[]>([]);
  const [cooperativas, setCooperativas] = useState<CooperativaPublica[]>([]);
  const [origenId, setOrigenId] = useState<string>('');
  const [destinoId, setDestinoId] = useState<string>('');
  const [fecha, setFecha] = useState<string>(today);
  const [horaMin, setHoraMin] = useState<string>('');
  const [resultados, setResultados] = useState<HorarioPublico[]>([]);
  const [buscado, setBuscado] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedHorario, setSelectedHorario] = useState<number | null>(null);

  const termsDialogRef = useRef<HTMLDialogElement | null>(null);
  const privacyDialogRef = useRef<HTMLDialogElement | null>(null);

  const runSearch = useCallback(
    async (ori: string, dst: string, fch: string, hora: string) => {
      if (!ori || !dst || !fch) return;
      setLoading(true);
      setErrorMsg(null);
      setBuscado(true);
      try {
        const horaQuery = hora ? `&horaMin=${encodeURIComponent(hora)}` : '';
        const res = await apiFetch<HorarioPublico[]>(
          `/horarios/search?fecha=${encodeURIComponent(fch)}&origenId=${encodeURIComponent(ori)}&destinoId=${encodeURIComponent(dst)}${horaQuery}`
        );
        setResultados(res);
      } catch (err) {
        setResultados([]);
        setErrorMsg(
          err instanceof Error
            ? `No pudimos consultar las salidas: ${err.message}`
            : 'No pudimos consultar las salidas disponibles. Intenta nuevamente en unos segundos.'
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [cities, coops] = await Promise.all([
        apiFetch<Ciudad[]>('/rutas/ciudades'),
        apiFetch<CooperativaPublica[]>('/cooperativas/publicas').catch(() => []),
      ]);
      setCiudades(cities);
      setCooperativas(coops);

      const quito = cities.find((c) => c.nombre.toLowerCase() === 'quito') ?? cities[0];
      const cuenca = cities.find((c) => c.nombre.toLowerCase() === 'cuenca') ?? cities[1];
      if (quito && cuenca) {
        const ori = String(quito.id);
        const dst = String(cuenca.id);
        setOrigenId(ori);
        setDestinoId(dst);
        await runSearch(ori, dst, today, '');
      } else {
        setLoading(false);
      }
    } catch {
      setErrorMsg('No pudimos cargar las rutas disponibles en este momento.');
      setLoading(false);
    }
  }, [runSearch, today]);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!origenId || !destinoId || !fecha) return;
    if (origenId === destinoId) {
      setErrorMsg('El origen y el destino deben ser ciudades distintas.');
      return;
    }
    await runSearch(origenId, destinoId, fecha, horaMin);
  };

  const handleSwapCities = () => {
    if (!origenId || !destinoId) return;
    setOrigenId(destinoId);
    setDestinoId(origenId);
  };

  const handleSelectTrip = (idHorario: number) => {
    if (!user) {
      navigate('/login');
      return;
    }
    if (user.role !== 'USUARIO') {
      navigate('/dashboard');
      return;
    }
    setSelectedHorario(idHorario);
  };

  return (
    <div className="min-h-screen bg-surface-50 flex flex-col text-surface-900">
      <a
        href="#contenido-principal"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-brand-700 focus:text-white focus:font-semibold"
      >
        Saltar al contenido principal
      </a>

      <header className="bg-white/95 backdrop-blur border-b border-surface-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-2.5 font-extrabold text-xl text-brand-700">
            <div className="w-9 h-9 rounded-lg bg-brand-600 text-white flex items-center justify-center">
              <Bus className="w-5 h-5" aria-hidden="true" />
            </div>
            <span>GoBuss</span>
          </Link>

          <nav aria-label="Principal" className="hidden md:flex items-center gap-6 text-sm font-semibold text-surface-700">
            <a href="#como-funciona" className="hover:text-brand-700 transition-colors py-1">
              Cómo funciona
            </a>
            <a href="#para-cooperativas" className="hover:text-brand-700 transition-colors py-1">
              Para cooperativas
            </a>
            <a href="#contacto" className="hover:text-brand-700 transition-colors py-1">
              Contacto
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            {user ? (
              <Link
                to="/dashboard"
                className="gb-btn-primary"
              >
                Ir a mi panel ({user.role})
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="text-sm font-semibold text-surface-700 hover:text-brand-700 px-3 py-2.5 rounded-lg transition-colors"
                >
                  Iniciar sesión
                </Link>
                <Link
                  to="/register"
                  className="gb-btn-primary"
                >
                  Registrarse
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <section className="relative overflow-hidden bg-brand-950 text-white">
        <img
          src="/hero-ecuador.jpg"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-50"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-brand-950/95 via-brand-900/85 to-brand-950/75"
        />

        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-medium text-brand-100">
              Entorno de demostración · Ecuador
            </p>
            <h1 className="text-2xl sm:text-4xl font-black tracking-tight leading-tight">
              Compra tu boleto de bus en minutos y viaja con tu código QR
            </h1>
            <p className="text-brand-100 text-sm sm:text-base">
              Elige tu cooperativa y asiento en línea, paga de forma segura y presenta tu pase digital al abordar en cualquier terminal del país.
            </p>
          </div>

          <search>
            <form
              onSubmit={handleSearch}
              aria-label="Buscar salidas interprovinciales"
              className="bg-white text-surface-900 p-4 sm:p-5 rounded-xl shadow-xl border border-surface-200 grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_0.9fr_0.8fr_auto] gap-3 items-end"
            >
              <div>
                <label htmlFor="search-origen" className="gb-label">
                  Origen
                </label>
                <select
                  id="search-origen"
                  name="origenId"
                  value={origenId}
                  onChange={(e) => setOrigenId(e.target.value)}
                  className="gb-input"
                >
                  {ciudades.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-center md:pb-0.5">
                <button
                  type="button"
                  onClick={handleSwapCities}
                  aria-label="Intercambiar origen y destino"
                  title="Intercambiar origen y destino"
                  className="gb-btn-secondary px-2.5 min-w-[42px]"
                >
                  <ArrowLeftRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div>
                <label htmlFor="search-destino" className="gb-label">
                  Destino
                </label>
                <select
                  id="search-destino"
                  name="destinoId"
                  value={destinoId}
                  onChange={(e) => setDestinoId(e.target.value)}
                  className="gb-input"
                >
                  {ciudades.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="search-fecha" className="gb-label">
                  Fecha de viaje
                </label>
                <input
                  id="search-fecha"
                  name="fecha"
                  type="date"
                  lang="es-EC"
                  min={today}
                  value={fecha}
                  onChange={(e) => setFecha(e.target.value)}
                  className="gb-input tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="search-hora" className="gb-label">
                  Hora desde (opcional)
                </label>
                <input
                  id="search-hora"
                  name="horaMin"
                  type="time"
                  lang="es-EC"
                  value={horaMin}
                  onChange={(e) => setHoraMin(e.target.value)}
                  className="gb-input tabular-nums"
                />
              </div>

              <div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full md:w-auto gb-btn-primary px-5"
                >
                  <Search className="w-4 h-4" aria-hidden="true" />
                  {loading ? 'Buscando...' : 'Buscar viajes'}
                </button>
              </div>
            </form>
          </search>
        </div>
      </section>

      <main id="contenido-principal" tabIndex={-1} className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 flex-1 space-y-12">
        <section aria-label="Salidas disponibles" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-surface-900">
              {loading ? 'Buscando salidas disponibles...' : `Salidas disponibles (${resultados.length})`}
            </h2>
            {!loading && buscado && resultados.length > 0 && (
              <span className="text-sm font-medium text-surface-600 tabular-nums">
                Mostrando {formatTripDateShort(fecha)}
              </span>
            )}
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="bg-danger-50 border border-danger-200 text-danger-900 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 text-sm font-medium">
                <AlertTriangle className="w-5 h-5 shrink-0 text-danger-600" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => (ciudades.length > 0 ? runSearch(origenId, destinoId, fecha, horaMin) : loadInitialData())}
                className="gb-btn-danger text-xs"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Reintentar
              </button>
            </div>
          )}

          {loading && (
            <div role="status" aria-live="polite" className="grid gap-3">
              <span className="sr-only">Cargando horarios de viaje...</span>
              {[1, 2, 3].map((item) => (
                <div
                  key={item}
                  className="gb-panel p-5 flex flex-col sm:flex-row justify-between gap-4"
                >
                  <div className="space-y-3 flex-1">
                    <div className="h-3 w-40 gb-skeleton" />
                    <div className="h-6 w-64 gb-skeleton" />
                    <div className="h-3 w-52 gb-skeleton" />
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="h-8 w-20 gb-skeleton" />
                    <div className="h-10 w-32 gb-skeleton" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && !errorMsg && buscado && resultados.length === 0 && (
            <div className="gb-panel p-8 text-center space-y-2">
              <p className="text-surface-800 font-semibold">
                No quedan salidas disponibles posteriores a la hora actual para esta ruta y fecha.
              </p>
              <p className="text-sm text-surface-600">
                Prueba eligiendo la fecha de mañana o intercambiando las ciudades de origen y destino.
              </p>
            </div>
          )}

          {!loading && !errorMsg && resultados.length > 0 && (
            <div className="grid gap-3">
              {resultados.map((h) => {
                const fewSeats = h.asientosDisponibles <= 8;
                const fechaFormateada = formatTripDateShort(h.fecha);
                return (
                  <article
                    key={h.idHorario}
                    className="gb-panel p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5 hover:border-brand-400 transition-colors"
                  >
                    <div className="space-y-3 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="text-xs font-semibold text-brand-700">
                          {h.cooperativaNombre}
                        </span>
                        {h.tipoServicio && (
                          <span className="text-xs font-semibold px-2.5 py-0.5 rounded-md bg-brand-50 text-brand-800 border border-brand-200">
                            {h.tipoServicio}
                          </span>
                        )}
                        <span className="text-xs font-medium text-surface-700 inline-flex items-center gap-1 tabular-nums">
                          <Calendar className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                          {fechaFormateada} · {h.horaSalida}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 sm:gap-6">
                        <div>
                          <div className="text-2xl font-black text-surface-900 leading-none tabular-nums">{h.horaSalida}</div>
                          <div className="text-xs font-semibold text-surface-700 mt-1 flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-brand-600" aria-hidden="true" />
                            {h.origen.nombre}
                          </div>
                        </div>

                        <div className="flex flex-col items-center text-xs font-medium text-surface-600 px-2">
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                            {h.duracionMinutos ? formatDuration(h.duracionMinutos) : 'Directo'}
                          </span>
                          <div className="w-20 h-px bg-surface-300 my-1 relative">
                            <ArrowRight className="w-3.5 h-3.5 text-brand-600 absolute -right-1 -top-1.5 bg-white" aria-hidden="true" />
                          </div>
                          <span>Estimado</span>
                        </div>

                        <div>
                          <div className="text-2xl font-black text-surface-900 leading-none flex items-baseline gap-1 tabular-nums">
                            {h.horaLlegada ?? '—'}
                            {h.llegaDiaSiguiente && (
                              <span className="text-[11px] font-bold text-brand-700">+1 día</span>
                            )}
                          </div>
                          <div className="text-xs font-semibold text-surface-700 mt-1">{h.destino.nombre}</div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-surface-700">
                        <span className="font-medium tabular-nums">
                          Bus #{h.unidad.numero} ({h.unidad.placa})
                          {h.unidad.marca ? ` · ${h.unidad.marca} ${h.unidad.modelo ?? ''}` : ''}
                        </span>
                        {fewSeats ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-warning-900 bg-warning-100 border border-warning-300 px-2.5 py-0.5 rounded-md tabular-nums">
                            <AlertTriangle className="w-3.5 h-3.5 text-warning-700" aria-hidden="true" />
                            Quedan {h.asientosDisponibles} asientos
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-success-800 bg-success-50 border border-success-200 px-2.5 py-0.5 rounded-md tabular-nums">
                            <Users className="w-3.5 h-3.5 text-success-700" aria-hidden="true" />
                            {h.asientosDisponibles} asientos disponibles
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex sm:flex-row lg:flex-col items-center lg:items-end justify-between gap-3 border-t lg:border-t-0 lg:border-l border-surface-200 pt-3 lg:pt-0 lg:pl-6 shrink-0">
                      <div className="text-left lg:text-right">
                        <div className="text-xs font-medium text-surface-600">Tarifa por pasajero</div>
                        <div className="text-2xl font-black text-brand-700 tabular-nums">{formatCurrencyEC(h.precio)}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectTrip(h.idHorario)}
                        className="gb-btn-primary px-5"
                      >
                        Elegir asientos
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {cooperativas.length > 0 && (
          <section aria-label="Cooperativas aliadas" className="space-y-4">
            <div>
              <h2 className="text-lg font-bold text-surface-900">Cooperativas aliadas</h2>
              <p className="text-sm text-surface-600">
                Operadores habilitados en nuestra red de boletería digital interprovincial.
              </p>
            </div>
            <ul className="gb-panel divide-y divide-surface-200 sm:divide-y-0 sm:grid sm:grid-cols-2 lg:grid-cols-3">
              {cooperativas.map((coop) => (
                <li
                  key={coop.nombre}
                  className="flex items-start gap-3 p-4 sm:border-b sm:border-r border-surface-200"
                >
                  <Building2 className="w-4 h-4 text-brand-700 mt-0.5 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-surface-900">{coop.nombre}</div>
                    <div className="text-xs text-surface-600 mt-0.5">{coop.direccion}</div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-label="Beneficios para el pasajero" className="border-y border-surface-200 py-8 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="space-y-1.5">
            <QrCode className="w-5 h-5 text-brand-700" aria-hidden="true" />
            <h2 className="font-bold text-base text-surface-900">Boleto a prueba de falsificaciones</h2>
            <p className="text-sm text-surface-600">
              Tu QR se verifica incluso sin señal en carretera.
            </p>
          </div>
          <div className="space-y-1.5">
            <Smartphone className="w-5 h-5 text-brand-700" aria-hidden="true" />
            <h2 className="font-bold text-base text-surface-900">Tu boleto siempre contigo</h2>
            <p className="text-sm text-surface-600">
              Descárgalo en PDF o guárdalo en la billetera de tu teléfono.
            </p>
          </div>
          <div className="space-y-1.5">
            <ShieldCheck className="w-5 h-5 text-brand-700" aria-hidden="true" />
            <h2 className="font-bold text-base text-surface-900">Sin asientos duplicados</h2>
            <p className="text-sm text-surface-600">
              Tu asiento queda reservado 15 minutos mientras pagas.
            </p>
          </div>
        </section>

        <section id="como-funciona" className="space-y-4 scroll-mt-20">
          <div>
            <h2 className="text-2xl font-bold text-surface-900">Cómo funciona</h2>
            <p className="text-sm text-surface-600">Viaja sin hacer filas en boletería en tres pasos.</p>
          </div>
          <ol className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <li className="border-t-2 border-brand-600 pt-4 space-y-1.5">
              <span className="text-xs font-bold text-brand-700 tabular-nums">01</span>
              <h3 className="font-bold text-surface-900">Elige tu ruta y horario</h3>
              <p className="text-sm text-surface-600">
                Compara cooperativas, horarios de salida y tipos de servicio entre ciudades del Ecuador.
              </p>
            </li>
            <li className="border-t-2 border-brand-600 pt-4 space-y-1.5">
              <span className="text-xs font-bold text-brand-700 tabular-nums">02</span>
              <h3 className="font-bold text-surface-900">Selecciona tu asiento y paga</h3>
              <p className="text-sm text-surface-600">
                Escoge tu puesto exacto en el mapa del bus; queda bloqueado 15 minutos durante tu compra.
              </p>
            </li>
            <li className="border-t-2 border-brand-600 pt-4 space-y-1.5">
              <span className="text-xs font-bold text-brand-700 tabular-nums">03</span>
              <h3 className="font-bold text-surface-900">Aborda con tu código QR</h3>
              <p className="text-sm text-surface-600">
                Muestra el boleto desde tu correo, PDF o billetera móvil directamente al conductor al subir.
              </p>
            </li>
          </ol>
        </section>

        <section
          id="para-cooperativas"
          className="scroll-mt-20 bg-brand-950 text-white rounded-2xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
        >
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-semibold text-brand-200">
              Para cooperativas de transporte
            </p>
            <h2 className="text-2xl font-bold">Digitaliza tu boletería y controla tu flota en tiempo real</h2>
            <p className="text-sm text-brand-100">
              Administra rutas, unidades, frecuencias recurrentes, conductores y reportes de ocupación desde un panel dedicado por cooperativa, con validación de boletos en carretera incluso sin internet.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <a
              href="mailto:info@gobussec.com?subject=Afiliaci%C3%B3n%20de%20Cooperativa%20GoBuss"
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-white text-brand-900 font-bold text-sm inline-flex items-center gap-2 hover:bg-brand-50 transition-colors"
            >
              <Mail className="w-4 h-4" aria-hidden="true" />
              Solicitar afiliación
            </a>
            <Link
              to="/login"
              className="min-h-[44px] px-5 py-2.5 rounded-lg border border-white/40 text-white font-semibold text-sm inline-flex items-center hover:bg-white/10 transition-colors"
            >
              Acceso cooperativas
            </Link>
          </div>
        </section>
      </main>

      <footer id="contacto" className="bg-white border-t border-surface-200 mt-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-extrabold text-brand-700">
              <Bus className="w-5 h-5" aria-hidden="true" />
              <span>GoBuss Ecuador</span>
            </div>
            <p className="text-xs text-surface-600">
              Plataforma de boletería digital interprovincial · Quito, Ecuador · Contacto:{' '}
              <a href="mailto:info@gobussec.com" className="font-semibold text-brand-700 hover:underline">
                info@gobussec.com
              </a>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-surface-700">
            <button
              type="button"
              onClick={() => termsDialogRef.current?.showModal()}
              className="hover:text-brand-700 underline-offset-4 hover:underline py-2"
            >
              Términos de uso
            </button>
            <button
              type="button"
              onClick={() => privacyDialogRef.current?.showModal()}
              className="hover:text-brand-700 underline-offset-4 hover:underline py-2"
            >
              Privacidad
            </button>
          </div>
        </div>
      </footer>

      <dialog
        ref={termsDialogRef}
        aria-labelledby="terms-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) termsDialogRef.current?.close();
        }}
        className="rounded-xl border border-surface-200 p-6 max-w-lg w-[calc(100%-2rem)] shadow-2xl backdrop:bg-surface-900/50"
      >
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 id="terms-title" className="text-lg font-bold text-surface-900">
            Términos de uso · GoBuss
          </h2>
          <button
            type="button"
            onClick={() => termsDialogRef.current?.close()}
            aria-label="Cerrar términos de uso"
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-surface-600 hover:bg-surface-100 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="space-y-2 text-sm text-surface-700">
          <p>
            GoBuss opera actualmente en entorno de demostración. Los pagos y boletos emitidos durante pruebas no representan cobros bancarios reales ni pasajes comerciales válidos sin confirmación de la cooperativa emisora.
          </p>
          <p>
            Las reservas temporales de asientos se mantienen durante 15 minutos antes de liberarse automáticamente.
          </p>
        </div>
      </dialog>

      <dialog
        ref={privacyDialogRef}
        aria-labelledby="privacy-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) privacyDialogRef.current?.close();
        }}
        className="rounded-xl border border-surface-200 p-6 max-w-lg w-[calc(100%-2rem)] shadow-2xl backdrop:bg-surface-900/50"
      >
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 id="privacy-title" className="text-lg font-bold text-surface-900">
            Política de privacidad · GoBuss
          </h2>
          <button
            type="button"
            onClick={() => privacyDialogRef.current?.close()}
            aria-label="Cerrar política de privacidad"
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-surface-600 hover:bg-surface-100 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="space-y-2 text-sm text-surface-700">
          <p>
            Los datos de identificación (nombre, cédula y correo electrónico) se utilizan únicamente para emitir pases de abordar nominativos y enviar copias del boleto al pasajero.
          </p>
          <p>
            Para consultas o eliminación de datos de prueba, escribe a{' '}
            <a href="mailto:info@gobussec.com" className="font-semibold text-brand-700 underline">
              info@gobussec.com
            </a>
            .
          </p>
        </div>
      </dialog>

      {selectedHorario && (
        <AsientosModal
          isOpen={true}
          horarioId={selectedHorario}
          onClose={() => setSelectedHorario(null)}
        />
      )}
    </div>
  );
};
