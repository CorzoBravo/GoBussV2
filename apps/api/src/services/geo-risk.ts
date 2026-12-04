export interface RequestGeo {
  country: string | null;
  region: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  timezone: string | null;
  asn: number | null;
  asOrganization: string | null;
}

function asCleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asCoordNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asAsnNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

/**
 * Extrae la geolocalización de borde inyectada por Cloudflare en `request.cf`.
 * Nunca confía en cabeceras enviadas por el cliente.
 */
export function readCloudflareGeo(req: Request): RequestGeo {
  const cf = (req as Request & { cf?: Record<string, unknown> }).cf;
  if (!cf || typeof cf !== 'object') {
    return {
      country: null,
      region: null,
      city: null,
      latitude: null,
      longitude: null,
      timezone: null,
      asn: null,
      asOrganization: null,
    };
  }
  return {
    country: asCleanString(cf.country),
    region: asCleanString(cf.region),
    city: asCleanString(cf.city),
    latitude: asCoordNumber(cf.latitude),
    longitude: asCoordNumber(cf.longitude),
    timezone: asCleanString(cf.timezone),
    asn: asAsnNumber(cf.asn),
    asOrganization: asCleanString(cf.asOrganization),
  };
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const rKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * rKm * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function nearestCity<
  T extends { id: number; nombre: string; latitud: number | null; longitud: number | null },
>(lat: number, lng: number, ciudades: T[]): { id: number; nombre: string; distanciaKm: number } | null {
  let best: { id: number; nombre: string; distanciaKm: number } | null = null;
  for (const c of ciudades) {
    if (
      c.latitud === null ||
      c.longitud === null ||
      !Number.isFinite(c.latitud) ||
      !Number.isFinite(c.longitud)
    ) {
      continue;
    }
    const dist = haversineKm(lat, lng, c.latitud, c.longitud);
    if (!best || dist < best.distanciaKm) {
      best = { id: c.id, nombre: c.nombre, distanciaKm: Math.round(dist) };
    }
  }
  return best;
}

const DATACENTER_ASNS = new Set([
  16509, 14618, 15169, 396982, 8075, 14061, 63949, 16276, 24940, 20473, 9009, 60068, 212238, 51167,
  31898, 45102, 132203, 12876, 136787,
]);

const DATACENTER_ORG_RE =
  /amazon|aws|google cloud|microsoft|azure|digitalocean|linode|akamai|ovh|hetzner|vultr|choopa|m247|datacamp|cdn77|leaseweb|contabo|oracle|alibaba|tencent|scaleway|hostinger|ionos|nordvpn|expressvpn|proton|surfshark|mullvad|private internet/i;

function normalizeTimezone(tz: string): string {
  const clean = tz.trim();
  if (clean === 'America/Guayaquil' || clean === 'Pacific/Galapagos') {
    return 'EC_TZ';
  }
  return clean;
}

export function computeGeoRisk(input: {
  geo: RequestGeo;
  clientTimezone?: string | null;
  gpsLat?: number | null;
  gpsLng?: number | null;
}): {
  puntaje: number;
  nivel: 'BAJO' | 'MEDIO' | 'ALTO';
  senales: string[];
  distanciaGpsIpKm: number | null;
} {
  const { geo, clientTimezone, gpsLat, gpsLng } = input;
  let puntaje = 0;
  const senales: string[] = [];

  const isDatacenterAsn = geo.asn !== null && DATACENTER_ASNS.has(geo.asn);
  const isDatacenterOrg = geo.asOrganization !== null && DATACENTER_ORG_RE.test(geo.asOrganization);
  if (isDatacenterAsn || isDatacenterOrg) {
    puntaje += 40;
    senales.push('ASN_CENTRO_DATOS');
  }

  if (geo.country) {
    if (geo.country.toUpperCase() !== 'EC') {
      puntaje += 25;
      senales.push('FUERA_DE_ECUADOR');
    }
  } else {
    senales.push('SIN_DATOS_GEO');
  }

  if (geo.timezone && clientTimezone && clientTimezone.trim().length > 0) {
    if (normalizeTimezone(geo.timezone) !== normalizeTimezone(clientTimezone)) {
      puntaje += 20;
      senales.push('ZONA_HORARIA_DISTINTA');
    }
  }

  let distanciaGpsIpKm: number | null = null;
  if (
    geo.latitude !== null &&
    geo.longitude !== null &&
    gpsLat !== undefined &&
    gpsLat !== null &&
    gpsLng !== undefined &&
    gpsLng !== null &&
    Number.isFinite(gpsLat) &&
    Number.isFinite(gpsLng)
  ) {
    distanciaGpsIpKm = Math.round(haversineKm(geo.latitude, geo.longitude, gpsLat, gpsLng));
    if (distanciaGpsIpKm > 300) {
      puntaje += 25;
      senales.push('GPS_LEJOS_DE_IP');
    }
  }

  const bounded = Math.min(100, puntaje);
  const nivel: 'BAJO' | 'MEDIO' | 'ALTO' =
    bounded >= 50 ? 'ALTO' : bounded >= 25 ? 'MEDIO' : 'BAJO';

  return {
    puntaje: bounded,
    nivel,
    senales,
    distanciaGpsIpKm,
  };
}
