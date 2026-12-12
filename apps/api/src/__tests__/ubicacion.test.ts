import { beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { generateSigningKeyPair } from '@gobuss/shared';
import { createApp } from '../app';
import { createAuth } from '../auth';
import { loadConfig } from '../config/env';
import { createPgliteDb, schema } from '../db';
import { ensureSchema } from '../db/ensure-schema';
import { clearExternalDataCache, type FetchLike } from '../services/external-data';
import { type RequestGeo } from '../services/geo-risk';
import { MemoryEmailQueue } from '../services/email-queue';
import { SimulatedPaymentGateway } from '../services/payment-gateway';
import { workerPdfGenerator } from '../services/pdf-worker';
import { RealtimeHub } from '../services/realtime-sse';
import { MemorySeatLockManager } from '../services/seat-locks';
import { getNowInEcuador } from '../utils/datetime';

function shiftIsoDay(isoDay: string, deltaDays: number): string {
  const d = new Date(`${isoDay}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

describe('Ubicación de pasajero, clima, alertas y auditoría geo de compras', () => {
  const keys = generateSigningKeyPair();
  let app: ReturnType<typeof createApp>;
  let db: ReturnType<typeof createPgliteDb>;

  let currentGeo: RequestGeo = {
    country: 'EC',
    region: 'Pichincha',
    city: 'Quito',
    latitude: -0.19,
    longitude: -78.48,
    timezone: 'America/Guayaquil',
    asn: 28006,
    asOrganization: 'CNT EP',
  };
  let failNager = false;
  let failWeather = false;

  let adminCookies = '';
  let coopBCookies = '';
  let pasajeroCookies = '';
  let quitoId = 0;
  let horarioHoyId = 0;

  async function req(path: string, init: RequestInit = {}, cookies = '') {
    const headers = new Headers(init.headers);
    if (cookies) headers.set('cookie', cookies);
    if (init.body && !headers.has('content-type')) {
      headers.set('content-type', 'application/json');
    }
    return app.fetch(new Request(`http://localhost:3000${path}`, { ...init, headers }));
  }

  function extractCookies(res: Response): string {
    const setCookies = res.headers.getSetCookie?.() ?? [];
    if (setCookies.length > 0) return setCookies.map((c) => c.split(';')[0]).join('; ');
    const single = res.headers.get('set-cookie');
    return single ? single.split(';')[0] : '';
  }

  beforeAll(async () => {
    const pglite = new PGlite();
    db = createPgliteDb(pglite);
    await ensureSchema(db);

    const config = loadConfig({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-only-better-auth-secret-minimum-32-chars!!',
      BETTER_AUTH_URL: 'http://localhost:3000',
      ED25519_PRIVATE_KEY: keys.privateKeyHex,
      ED25519_PUBLIC_KEY: keys.publicKeyHex,
    });

    const auth = createAuth(db, config);
    const fakeFetch: FetchLike = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const { fecha: hoy } = getNowInEcuador();
      if (url.includes('date.nager.at')) {
        if (failNager) return new Response('error', { status: 502 });
        const feriadoFecha = shiftIsoDay(hoy, 5);
        return Response.json([{ date: feriadoFecha, localName: 'Feriado de Prueba' }]);
      }
      if (url.includes('geocoding-api.open-meteo.com')) {
        return Response.json({
          results: [{ latitude: -1.6636, longitude: -78.6546, country_code: 'EC' }],
        });
      }
      if (url.includes('tile.openstreetmap.org')) {
        return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        });
      }
      if (url.includes('api.open-meteo.com')) {
        if (failWeather) return new Response('error', { status: 503 });
        return Response.json({
          daily: {
            time: [hoy, shiftIsoDay(hoy, 1), shiftIsoDay(hoy, 2)],
            temperature_2m_max: [21.4, 22.1, 20.0],
            temperature_2m_min: [10.2, 11.0, 9.8],
            precipitation_probability_max: [20, 65, 10],
            weather_code: [1, 61, 0],
          },
        });
      }
      throw new Error(`Unexpected external URL: ${url}`);
    };

    app = createApp({
      db,
      auth,
      config,
      locks: new MemorySeatLockManager(),
      realtime: new RealtimeHub(),
      emailQueue: new MemoryEmailQueue(config),
      payment: new SimulatedPaymentGateway(),
      pdf: workerPdfGenerator,
      resolveGeo: () => currentGeo,
      fetchExternal: fakeFetch,
    });

    const adminSignUp = await auth.api.signUpEmail({
      body: {
        email: 'admin-geo@gobuss.ec',
        password: 'AdminPassword123!',
        name: 'Admin Geo',
        username: 'admingeo',
      },
    });
    await db
      .update(schema.user)
      .set({ role: 'ADMIN', cedula: 'admingeo' })
      .where(eq(schema.user.id, adminSignUp.user.id));

    const adminLogin = await req('/api/auth/sign-in/username', {
      method: 'POST',
      body: JSON.stringify({ username: 'admingeo', password: 'AdminPassword123!' }),
    });
    adminCookies = extractCookies(adminLogin);

    for (const coop of [
      { ruc: '8800000000001', nombre: 'Coop Sierra', correo: 'sierra@test.ec' },
      { ruc: '8800000000002', nombre: 'Coop Costa', correo: 'costa@test.ec' },
    ]) {
      const cRes = await req(
        '/api/cooperativas',
        {
          method: 'POST',
          body: JSON.stringify({
            ruc: coop.ruc,
            nombre: coop.nombre,
            direccion: 'Terminal',
            correo: coop.correo,
            clave: 'CoopPassword123!',
          }),
        },
        adminCookies
      );
      expect(cRes.status).toBe(201);
      await req(`/api/cooperativas/${coop.ruc}/aprobar`, { method: 'PATCH' }, adminCookies);
    }

    const coopALogin = await req('/api/auth/sign-in/username', {
      method: 'POST',
      body: JSON.stringify({ username: '8800000000001', password: 'CoopPassword123!' }),
    });
    const coopACookies = extractCookies(coopALogin);

    const coopBLogin = await req('/api/auth/sign-in/username', {
      method: 'POST',
      body: JSON.stringify({ username: '8800000000002', password: 'CoopPassword123!' }),
    });
    coopBCookies = extractCookies(coopBLogin);

    const qRes = await req(
      '/api/rutas/ciudades',
      {
        method: 'POST',
        body: JSON.stringify({ nombre: 'Quito', latitud: -0.1807, longitud: -78.4678 }),
      },
      adminCookies
    );
    expect(qRes.status).toBe(201);
    quitoId = ((await qRes.json()) as { id: number }).id;

    const gRes = await req(
      '/api/rutas/ciudades',
      {
        method: 'POST',
        body: JSON.stringify({ nombre: 'Guayaquil', latitud: -2.171, longitud: -79.9224 }),
      },
      adminCookies
    );
    expect(gRes.status).toBe(201);
    const guayaquilId = ((await gRes.json()) as { id: number }).id;

    const rg = (await (
      await req(
        '/api/rutas/generales',
        { method: 'POST', body: JSON.stringify({ origenId: quitoId, destinoId: guayaquilId }) },
        adminCookies
      )
    ).json()) as { id: number };
    const rf = (await (
      await req(
        '/api/rutas/cooperativas/8800000000001',
        { method: 'POST', body: JSON.stringify({ rutaGeneralId: rg.id, precio: 14 }) },
        coopACookies
      )
    ).json()) as { id: number };
    const uni = (await (
      await req(
        '/api/cooperativas/8800000000001/unidades',
        { method: 'POST', body: JSON.stringify({ numero: 21, placa: 'PBB-2121', capacidad: 20 }) },
        coopACookies
      )
    ).json()) as { id: number };
    await req(
      '/api/cooperativas/8800000000001/conductores',
      { method: 'POST', body: JSON.stringify({ cedula: '1710000033', nombre: 'Conductor Geo' }) },
      coopACookies
    );

    const hoyEc = getNowInEcuador().fecha;
    const mananaEc = shiftIsoDay(hoyEc, 1);

    const hHoyRes = await req(
      '/api/horarios/cooperativa/8800000000001',
      {
        method: 'POST',
        body: JSON.stringify({
          rutaFinalId: rf.id,
          unidadId: uni.id,
          conductorCedula: '1710000033',
          fecha: hoyEc,
          horaSalida: '23:59',
        }),
      },
      coopACookies
    );
    expect(hHoyRes.status).toBe(201);
    horarioHoyId = ((await hHoyRes.json()) as Array<{ id: number }>)[0].id;

    await req(
      '/api/horarios/cooperativa/8800000000001',
      {
        method: 'POST',
        body: JSON.stringify({
          rutaFinalId: rf.id,
          unidadId: uni.id,
          conductorCedula: '1710000033',
          fecha: mananaEc,
          horaSalida: '08:00',
        }),
      },
      coopACookies
    );

    const reg = await req('/api/registro/pasajero', {
      method: 'POST',
      body: JSON.stringify({
        cedula: '1710000041',
        nombres: 'Lucía Pasajera',
        email: 'lucia-geo@test.ec',
        password: 'UserPassword123!',
      }),
    });
    expect(reg.status).toBe(201);
    pasajeroCookies = extractCookies(reg);
    await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.email, 'lucia-geo@test.ec'));
  });

  beforeEach(() => {
    clearExternalDataCache();
    failNager = false;
    failWeather = false;
    currentGeo = {
      country: 'EC',
      region: 'Pichincha',
      city: 'Quito',
      latitude: -0.19,
      longitude: -78.48,
      timezone: 'America/Guayaquil',
      asn: 28006,
      asOrganization: 'CNT EP',
    };
  });

  test('audita solo compras MEDIO/ALTO sin bloquearlas y restringe /admin/compras-riesgo a ADMIN', async () => {
    // 1. Compra con riesgo BAJO (IP residencial EC) no escribe en compras_geo_auditoria
    const lockLow = await req(
      '/api/reservas',
      { method: 'POST', body: JSON.stringify({ horarioId: horarioHoyId, asientosNumeros: [2] }) },
      pasajeroCookies
    );
    expect(lockLow.status).toBe(200);
    const buyLowRes = await req(
      '/api/boletos',
      {
        method: 'POST',
        body: JSON.stringify({
          horarioId: horarioHoyId,
          asientosNumeros: [2],
          contexto: { zonaHoraria: 'America/Guayaquil' },
        }),
      },
      pasajeroCookies
    );
    expect(buyLowRes.status).toBe(201);
    const boughtLow = (await buyLowRes.json()) as { idBoleto: number };
    const auditAfterLow = await db.select().from(schema.comprasGeoAuditoria);
    expect(auditAfterLow.some((r) => r.boletoId === boughtLow.idBoleto)).toBe(false);

    // 2. Compra con riesgo ALTO (DigitalOcean/US) sí escribe auditoría sin bloquear
    currentGeo = {
      country: 'US',
      region: 'New York',
      city: 'New York',
      latitude: 40.71,
      longitude: -74.0,
      timezone: 'America/New_York',
      asn: 14061,
      asOrganization: 'DigitalOcean, LLC',
    };

    const resLock = await req(
      '/api/reservas',
      { method: 'POST', body: JSON.stringify({ horarioId: horarioHoyId, asientosNumeros: [1] }) },
      pasajeroCookies
    );
    expect(resLock.status).toBe(200);

    const buyRes = await req(
      '/api/boletos',
      {
        method: 'POST',
        body: JSON.stringify({
          horarioId: horarioHoyId,
          asientosNumeros: [1],
          contexto: { zonaHoraria: 'America/Guayaquil' },
        }),
      },
      pasajeroCookies
    );
    expect(buyRes.status).toBe(201);
    const bought = (await buyRes.json()) as { idBoleto: number };

    const auditRows = await db.select().from(schema.comprasGeoAuditoria);
    const matched = auditRows.find((r) => r.boletoId === bought.idBoleto);
    expect(matched).toBeDefined();
    expect(matched?.riesgoNivel).toBe('ALTO');
    expect(matched?.pais).toBe('US');

    const adminListRes = await req('/api/admin/compras-riesgo?limit=10', {}, adminCookies);
    expect(adminListRes.status).toBe(200);
    const adminList = (await adminListRes.json()) as Array<{ boletoId: number; senales: string[]; riesgoNivel: string }>;
    const row = adminList.find((x) => x.boletoId === bought.idBoleto);
    expect(row?.riesgoNivel).toBe('ALTO');
    expect(row?.senales).toContain('ASN_CENTRO_DATOS');
    expect(row?.senales).toContain('FUERA_DE_ECUADOR');

    // Cooperativa y pasajero reciben 403
    const coopBRes = await req('/api/admin/compras-riesgo?limit=10', {}, coopBCookies);
    expect(coopBRes.status).toBe(403);

    const userBlocked = await req('/api/admin/compras-riesgo', {}, pasajeroCookies);
    expect(userBlocked.status).toBe(403);
  });

  test('/pasajero/inicio detecta IP y GPS, recomienda salidas, rutas, alertas y climaDestino', async () => {
    const ipRes = await req('/api/pasajero/inicio', {}, pasajeroCookies);
    expect(ipRes.status).toBe(200);
    const ipBody = (await ipRes.json()) as {
      ubicacion: { fuente: string; ciudadCercana: { nombre: string } | null };
      salenHoy: Array<{ idHorario: number; horaSalida: string }>;
      rutasPopulares: Array<{ origen: { nombre: string }; destino: { nombre: string } }>;
      viajesFrecuentes: Array<{ origen: { nombre: string }; destino: { nombre: string } }>;
      alertas: Array<{ tipo: string }>;
      climaDestino: { ciudadId: number; nombre: string } | null;
    };

    expect(ipBody.ubicacion.fuente).toBe('IP');
    expect(ipBody.ubicacion.ciudadCercana?.nombre).toBe('Quito');
    expect(ipBody.salenHoy.some((s) => s.idHorario === horarioHoyId && s.horaSalida === '23:59')).toBe(true);
    expect(ipBody.viajesFrecuentes.some((v) => v.origen.nombre === 'Quito' && v.destino.nombre === 'Guayaquil')).toBe(true);
    expect(ipBody.alertas.some((a) => a.tipo === 'FERIADO')).toBe(true);
    expect(ipBody.climaDestino).not.toBeNull();
    expect(ipBody.climaDestino?.nombre).toBe('Guayaquil');

    // GPS en Guayaquil sobreescribe fuente IP
    const gpsRes = await req('/api/pasajero/inicio?lat=-2.17&lng=-79.92', {}, pasajeroCookies);
    expect(gpsRes.status).toBe(200);
    const gpsBody = (await gpsRes.json()) as {
      ubicacion: { fuente: string; ciudadCercana: { nombre: string } | null };
    };
    expect(gpsBody.ubicacion.fuente).toBe('GPS');
    expect(gpsBody.ubicacion.ciudadCercana?.nombre).toBe('Guayaquil');

    // Si Nager falla, responde 200 sin alertas de feriado
    clearExternalDataCache();
    failNager = true;
    const noNagerRes = await req('/api/pasajero/inicio', {}, pasajeroCookies);
    expect(noNagerRes.status).toBe(200);
    const noNagerBody = (await noNagerRes.json()) as { alertas: Array<{ tipo: string }> };
    expect(noNagerBody.alertas.some((a) => a.tipo === 'FERIADO')).toBe(false);

    // ADMIN no puede entrar a /pasajero/inicio
    const adminForbidden = await req('/api/pasajero/inicio', {}, adminCookies);
    expect(adminForbidden.status).toBe(403);
  });

  test('/clima devuelve pronóstico de 3 días, 503 si falla Open-Meteo y 400 con parámetro inválido', async () => {
    const okRes = await req(`/api/clima?ciudadId=${quitoId}`);
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as { ciudad: { nombre: string }; dias: unknown[] };
    expect(okBody.ciudad.nombre).toBe('Quito');
    expect(okBody.dias.length).toBe(3);

    clearExternalDataCache();
    failWeather = true;
    const failRes = await req(`/api/clima?ciudadId=${quitoId}`);
    expect(failRes.status).toBe(503);

    const badParam = await req('/api/clima?ciudadId=abc');
    expect(badParam.status).toBe(400);
  });

  test('POST /rutas/ciudades geocodifica automáticamente por catálogo local y Open-Meteo', async () => {
    const lojaRes = await req(
      '/api/rutas/ciudades',
      { method: 'POST', body: JSON.stringify({ nombre: 'Loja' }) },
      adminCookies
    );
    expect(lojaRes.status).toBe(201);
    const loja = (await lojaRes.json()) as { latitud: number | null; longitud: number | null };
    expect(loja.latitud).toBe(-3.9931);
    expect(loja.longitud).toBe(-79.2042);

    const remotaRes = await req(
      '/api/rutas/ciudades',
      { method: 'POST', body: JSON.stringify({ nombre: 'Parroquia Remota Test' }) },
      adminCookies
    );
    expect(remotaRes.status).toBe(201);
    const remota = (await remotaRes.json()) as { latitud: number | null; longitud: number | null };
    expect(remota.latitud).toBe(-1.6636);
    expect(remota.longitud).toBe(-78.6546);

    const geoAdminRes = await req('/api/rutas/ciudades/geocodificar?q=Loja', {}, adminCookies);
    expect(geoAdminRes.status).toBe(200);
    expect(await geoAdminRes.json()).toEqual({ latitud: -3.9931, longitud: -79.2042 });

    const geoCoopRes = await req('/api/rutas/ciudades/geocodificar?q=Loja', {}, coopBCookies);
    expect(geoCoopRes.status).toBe(403);

    const geoShortRes = await req('/api/rutas/ciudades/geocodificar?q=a', {}, adminCookies);
    expect(geoShortRes.status).toBe(400);

    const tileAdminRes = await req('/api/rutas/mapa/tiles/7/36/64.png', {}, adminCookies);
    expect(tileAdminRes.status).toBe(200);
    expect(tileAdminRes.headers.get('content-type')).toBe('image/png');

    const tileCoopRes = await req('/api/rutas/mapa/tiles/7/36/64.png', {}, coopBCookies);
    expect(tileCoopRes.status).toBe(403);

    const tileBadRes = await req('/api/rutas/mapa/tiles/99/0/0.png', {}, adminCookies);
    expect(tileBadRes.status).toBe(400);
  });
});
