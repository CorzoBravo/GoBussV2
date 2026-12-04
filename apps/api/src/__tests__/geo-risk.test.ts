import { describe, expect, test } from 'bun:test';
import {
  computeGeoRisk,
  haversineKm,
  nearestCity,
  readCloudflareGeo,
  type RequestGeo,
} from '../services/geo-risk';

const CIUDADES = [
  { id: 1, nombre: 'Quito', latitud: -0.1807, longitud: -78.4678 },
  { id: 2, nombre: 'Cuenca', latitud: -2.9006, longitud: -79.0045 },
  { id: 3, nombre: 'Guayaquil', latitud: -2.171, longitud: -79.9224 },
];

describe('geo-risk', () => {
  test('haversineKm calcula distancia aproximada Quito-Guayaquil entre 250 y 300 km', () => {
    const km = haversineKm(-0.1807, -78.4678, -2.171, -79.9224);
    expect(km).toBeGreaterThan(250);
    expect(km).toBeLessThan(300);
  });

  test('nearestCity devuelve Quito para coordenadas (-0.2, -78.5)', () => {
    const near = nearestCity(-0.2, -78.5, CIUDADES);
    expect(near?.nombre).toBe('Quito');
    expect(near?.distanciaKm).toBeLessThan(10);
  });

  test('conexión residencial en Ecuador con misma zona horaria produce riesgo BAJO (0)', () => {
    const geo: RequestGeo = {
      country: 'EC',
      region: 'Pichincha',
      city: 'Quito',
      latitude: -0.18,
      longitude: -78.47,
      timezone: 'America/Guayaquil',
      asn: 28006,
      asOrganization: 'CNT EP',
    };
    const res = computeGeoRisk({ geo, clientTimezone: 'America/Guayaquil' });
    expect(res.nivel).toBe('BAJO');
    expect(res.puntaje).toBe(0);
    expect(res.senales).toEqual([]);
  });

  test('DigitalOcean desde US produce riesgo ALTO con ASN_CENTRO_DATOS y FUERA_DE_ECUADOR', () => {
    const geo: RequestGeo = {
      country: 'US',
      region: 'New York',
      city: 'New York',
      latitude: 40.71,
      longitude: -74.0,
      timezone: 'America/New_York',
      asn: 14061,
      asOrganization: 'DigitalOcean, LLC',
    };
    const res = computeGeoRisk({ geo, clientTimezone: 'America/Guayaquil' });
    expect(res.nivel).toBe('ALTO');
    expect(res.senales).toContain('ASN_CENTRO_DATOS');
    expect(res.senales).toContain('FUERA_DE_ECUADOR');
    expect(res.senales).toContain('ZONA_HORARIA_DISTINTA');
  });

  test('Pacific/Galapagos y America/Guayaquil se tratan como equivalentes sin ZONA_HORARIA_DISTINTA', () => {
    const geo: RequestGeo = {
      country: 'EC',
      region: 'Galapagos',
      city: 'Puerto Ayora',
      latitude: -0.74,
      longitude: -90.31,
      timezone: 'Pacific/Galapagos',
      asn: 28006,
      asOrganization: 'CNT EP',
    };
    const res = computeGeoRisk({ geo, clientTimezone: 'America/Guayaquil' });
    expect(res.senales).not.toContain('ZONA_HORARIA_DISTINTA');
    expect(res.puntaje).toBe(0);
  });

  test('GPS en Loja e IP en Quito activa GPS_LEJOS_DE_IP con distancia > 300 km', () => {
    const geo: RequestGeo = {
      country: 'EC',
      region: 'Pichincha',
      city: 'Quito',
      latitude: -0.1807,
      longitude: -78.4678,
      timezone: 'America/Guayaquil',
      asn: 28006,
      asOrganization: 'CNT EP',
    };
    const res = computeGeoRisk({
      geo,
      clientTimezone: 'America/Guayaquil',
      gpsLat: -3.9931,
      gpsLng: -79.2042,
    });
    expect(res.senales).toContain('GPS_LEJOS_DE_IP');
    expect(res.distanciaGpsIpKm).toBeGreaterThan(300);
  });

  test('readCloudflareGeo devuelve todo null cuando Request no trae cf', () => {
    const geo = readCloudflareGeo(new Request('http://localhost/api/health'));
    expect(geo).toEqual({
      country: null,
      region: null,
      city: null,
      latitude: null,
      longitude: null,
      timezone: null,
      asn: null,
      asOrganization: null,
    });
  });
});
