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
