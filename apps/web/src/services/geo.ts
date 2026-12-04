export interface GeoCoords {
  latitud: number;
  longitud: number;
}

let lastKnownCoords: GeoCoords | null = null;

export function getClientTimezone(): string | undefined {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && tz.trim().length > 0 ? tz.trim() : undefined;
  } catch {
    return undefined;
  }
}

export async function isGeolocationGranted(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
      return false;
    }
    const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
    return status.state === 'granted';
  } catch {
    return false;
  }
}

export function requestPreciseLocation(): Promise<GeoCoords | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const latitud = Math.round(pos.coords.latitude * 1000) / 1000;
        const longitud = Math.round(pos.coords.longitude * 1000) / 1000;
        if (!Number.isFinite(latitud) || !Number.isFinite(longitud)) {
          resolve(null);
          return;
        }
        lastKnownCoords = { latitud, longitud };
        resolve(lastKnownCoords);
      },
      () => resolve(null),
      {
        enableHighAccuracy: false,
        timeout: 8000,
        maximumAge: 600_000,
      }
    );
  });
}

export function getLastCoords(): GeoCoords | null {
  return lastKnownCoords;
}

export function buildPurchaseContext(): {
  zonaHoraria?: string;
  latitud?: number;
  longitud?: number;
} {
  const ctx: { zonaHoraria?: string; latitud?: number; longitud?: number } = {};
  const tz = getClientTimezone();
  if (tz) ctx.zonaHoraria = tz;
  if (lastKnownCoords) {
    ctx.latitud = lastKnownCoords.latitud;
    ctx.longitud = lastKnownCoords.longitud;
  }
  return ctx;
}
