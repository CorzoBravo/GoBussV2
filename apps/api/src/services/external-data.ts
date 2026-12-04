export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

interface CacheEntry<T> {
  expires: number;
  value: T;
}

const moduleCache = new Map<string, CacheEntry<unknown>>();
const HOLIDAYS_TTL_MS = 24 * 60 * 60 * 1000;
const WEATHER_TTL_MS = 30 * 60 * 1000;

export function clearExternalDataCache(): void {
  moduleCache.clear();
}

export interface FeriadoEcuador {
  fecha: string;
  nombre: string;
}

export interface ClimaDia {
  fecha: string;
  max: number;
  min: number;
  probLluvia: number | null;
  codigo: number;
  descripcion: string;
}

function describeWmoCode(code: number): string {
  if (code === 0) return 'Despejado';
  if (code === 1 || code === 2) return 'Parcialmente nublado';
  if (code === 3) return 'Nublado';
  if (code === 45 || code === 48) return 'Niebla';
  if (code >= 51 && code <= 57) return 'Llovizna';
  if (code >= 61 && code <= 67) return 'Lluvia';
  if (code >= 71 && code <= 77) return 'Nieve';
  if (code >= 80 && code <= 82) return 'Chubascos';
  if (code >= 95 && code <= 99) return 'Tormenta';
  return 'Variable';
}

export async function fetchFeriadosEcuador(
  fetchFn: FetchLike,
  years: number[]
): Promise<FeriadoEcuador[]> {
  const uniqueYears = Array.from(new Set(years)).sort((a, b) => a - b);
  const all: FeriadoEcuador[] = [];

  for (const year of uniqueYears) {
    const key = `feriados:${year}`;
    const now = Date.now();
    const cached = moduleCache.get(key) as CacheEntry<FeriadoEcuador[]> | undefined;
    if (cached && cached.expires > now) {
      all.push(...cached.value);
      continue;
    }

    try {
      const res = await fetchFn(`https://date.nager.at/api/v3/PublicHolidays/${year}/EC`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) {
        console.warn(
          JSON.stringify({
            level: 'warn',
            event: 'nager_holidays_http_error',
            year,
            status: res.status,
          })
        );
        continue;
      }
      const raw = (await res.json()) as Array<{ date?: unknown; localName?: unknown; name?: unknown }>;
      if (!Array.isArray(raw)) continue;

      const parsed: FeriadoEcuador[] = [];
      for (const item of raw) {
        const fecha = typeof item?.date === 'string' ? item.date.trim() : '';
        const nombre =
          typeof item?.localName === 'string' && item.localName.trim()
            ? item.localName.trim()
            : typeof item?.name === 'string'
              ? item.name.trim()
              : '';
        if (/^\d{4}-\d{2}-\d{2}$/.test(fecha) && nombre) {
          parsed.push({ fecha, nombre });
        }
      }

      moduleCache.set(key, { expires: now + HOLIDAYS_TTL_MS, value: parsed });
      all.push(...parsed);
    } catch (err) {
      console.warn(
        JSON.stringify({
          level: 'warn',
          event: 'nager_holidays_fetch_failed',
          year,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  return all;
}

export async function fetchClima(
  fetchFn: FetchLike,
  lat: number,
  lng: number
): Promise<ClimaDia[]> {
  const key = `clima:${lat.toFixed(2)},${lng.toFixed(2)}`;
  const now = Date.now();
  const cached = moduleCache.get(key) as CacheEntry<ClimaDia[]> | undefined;
  if (cached && cached.expires > now) {
    return cached.value;
  }

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(String(lat))}` +
    `&longitude=${encodeURIComponent(String(lng))}` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code` +
    `&timezone=America%2FGuayaquil&forecast_days=3`;

  const res = await fetchFn(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) {
    throw new Error(`Open-Meteo HTTP ${res.status}`);
  }

  const payload = (await res.json()) as {
    daily?: {
      time?: unknown[];
      temperature_2m_max?: unknown[];
      temperature_2m_min?: unknown[];
      precipitation_probability_max?: unknown[];
      weather_code?: unknown[];
    };
  };

  const daily = payload?.daily;
  if (!daily || !Array.isArray(daily.time)) {
    throw new Error('Open-Meteo formato inválido');
  }

  const dias: ClimaDia[] = [];
  for (let i = 0; i < daily.time.length; i++) {
    const fecha = String(daily.time[i] ?? '');
    const max = Number(daily.temperature_2m_max?.[i]);
    const min = Number(daily.temperature_2m_min?.[i]);
    const probRaw = daily.precipitation_probability_max?.[i];
    const probLluvia =
      probRaw !== null && probRaw !== undefined && Number.isFinite(Number(probRaw))
        ? Math.round(Number(probRaw))
        : null;
    const codigo = Number(daily.weather_code?.[i] ?? 0);
    if (!fecha || !Number.isFinite(max) || !Number.isFinite(min)) continue;
    dias.push({
      fecha,
      max: Math.round(max),
      min: Math.round(min),
      probLluvia,
      codigo: Number.isFinite(codigo) ? codigo : 0,
      descripcion: describeWmoCode(Number.isFinite(codigo) ? codigo : -1),
    });
  }

  if (dias.length === 0) {
    throw new Error('Open-Meteo sin días de pronóstico');
  }

  moduleCache.set(key, { expires: now + WEATHER_TTL_MS, value: dias });
  return dias;
}

const ECUADOR_CITIES_COORDS: Record<string, { latitud: number; longitud: number }> = {
  quito: { latitud: -0.1807, longitud: -78.4678 },
  guayaquil: { latitud: -2.171, longitud: -79.9224 },
  cuenca: { latitud: -2.9006, longitud: -79.0045 },
  ambato: { latitud: -1.2491, longitud: -78.6168 },
  loja: { latitud: -3.9931, longitud: -79.2042 },
  manta: { latitud: -0.9677, longitud: -80.7089 },
  portoviejo: { latitud: -1.0546, longitud: -80.4545 },
  machala: { latitud: -3.2581, longitud: -79.9554 },
  'santo domingo': { latitud: -0.2531, longitud: -79.1754 },
  riobamba: { latitud: -1.6636, longitud: -78.6546 },
  ibarra: { latitud: 0.3517, longitud: -78.1223 },
  esmeraldas: { latitud: 0.9592, longitud: -79.654 },
  latacunga: { latitud: -0.9346, longitud: -78.6155 },
  tulcan: { latitud: 0.8119, longitud: -77.7173 },
  quevedo: { latitud: -1.0286, longitud: -79.4635 },
  milagro: { latitud: -2.134, longitud: -79.5941 },
  babahoyo: { latitud: -1.8022, longitud: -79.5344 },
  guaranda: { latitud: -1.5926, longitud: -78.9995 },
  azogues: { latitud: -2.7397, longitud: -78.8486 },
  tena: { latitud: -0.9938, longitud: -77.8129 },
  puyo: { latitud: -1.4837, longitud: -78.0026 },
  macas: { latitud: -2.3087, longitud: -78.1114 },
  'nueva loja': { latitud: 0.0847, longitud: -76.8828 },
  'lago agrio': { latitud: 0.0847, longitud: -76.8828 },
  'francisco de orellana': { latitud: -0.4665, longitud: -76.9872 },
  coca: { latitud: -0.4665, longitud: -76.9872 },
  zamora: { latitud: -4.0669, longitud: -78.9549 },
  'santa elena': { latitud: -2.2262, longitud: -80.8587 },
  salinas: { latitud: -2.2145, longitud: -80.9515 },
  banos: { latitud: -1.3964, longitud: -78.4247 },
  otavalo: { latitud: 0.2346, longitud: -78.2625 },
  daule: { latitud: -1.862, longitud: -79.9777 },
  duran: { latitud: -2.1737, longitud: -79.8371 },
  cayambe: { latitud: 0.043, longitud: -78.1452 },
  chone: { latitud: -0.6982, longitud: -80.0936 },
  pasaje: { latitud: -3.3256, longitud: -79.807 },
  huaquillas: { latitud: -3.4752, longitud: -80.2308 },
  playas: { latitud: -2.632, longitud: -80.3881 },
  montanita: { latitud: -1.8256, longitud: -80.7539 },
};

function normalizeCityName(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

export async function geocodeCiudadEcuador(
  fetchFn: FetchLike,
  nombre: string
): Promise<{ latitud: number; longitud: number } | null> {
  const normalized = normalizeCityName(nombre);
  if (!normalized) return null;

  const fromDict = ECUADOR_CITIES_COORDS[normalized];
  if (fromDict) {
    return fromDict;
  }

  try {
    const url =
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(nombre.trim())}` +
      `&count=5&language=es&format=json&countryCode=EC`;
    const res = await fetchFn(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;

    const payload = (await res.json()) as {
      results?: Array<{ latitude?: unknown; longitude?: unknown }>;
    };
    const first = payload?.results?.[0];
    if (!first) return null;
    const lat = Number(first.latitude);
    const lng = Number(first.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    return {
      latitud: Math.round(lat * 10_000) / 10_000,
      longitud: Math.round(lng * 10_000) / 10_000,
    };
  } catch {
    return null;
  }
}
