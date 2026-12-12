import { describe, expect, test, beforeAll } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { unzipSync } from 'fflate';
import { generateSigningKeyPair, verifyTicketToken } from '@gobuss/shared';
import { createPgliteDb, schema } from '../db';
import { ensureSchema } from '../db/ensure-schema';
import { loadConfig } from '../config/env';
import { createAuth } from '../auth';
import { MemorySeatLockManager } from '../services/seat-locks';
import { RealtimeHub } from '../services/realtime-sse';
import { MemoryEmailQueue } from '../services/email-queue';
import { SimulatedPaymentGateway } from '../services/payment-gateway';
import { createApp } from '../app';
import { generateQrPng, typstPdfGenerator } from '../services/pdf-typst';

describe('GoBuss v2 E2E (Better Auth + Redis Locks + Typst + QR Ed25519 + Wallet + Abordaje)', () => {
  const keys = generateSigningKeyPair();
  let app: ReturnType<typeof createApp>;
  let locks: MemorySeatLockManager;
  let db: ReturnType<typeof createPgliteDb>;

  let config: ReturnType<typeof loadConfig>;
  let adminCookies = '';
  let coopACookies = '';
  let pasajero1Cookies = '';
  let pasajero2Cookies = '';
  let conductorCookies = '';
  let conductorTempPass = '';
  let horarioId = 0;
  let ciudadQuitoId = 0;
  let ciudadCuencaId = 0;
  let rutaGeneralId = 0;
  let rutaFinalAId = 0;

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
    if (setCookies.length > 0) {
      return setCookies.map((c) => c.split(';')[0]).join('; ');
    }
    const single = res.headers.get('set-cookie');
    return single ? single.split(';')[0] : '';
  }

  beforeAll(async () => {
    const pglite = new PGlite();
    db = createPgliteDb(pglite);
    await ensureSchema(db);

    config = loadConfig({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-only-better-auth-secret-minimum-32-chars!!',
      BETTER_AUTH_URL: 'http://localhost:3000',
      ED25519_PRIVATE_KEY: keys.privateKeyHex,
      ED25519_PUBLIC_KEY: keys.publicKeyHex,
    });

    const auth = createAuth(db, config);
    locks = new MemorySeatLockManager();
    const realtime = new RealtimeHub();
    const emailQueue = new MemoryEmailQueue(config);

    app = createApp({
      db,
      auth,
      config,
      locks,
      realtime,
      emailQueue,
      payment: new SimulatedPaymentGateway(),
      pdf: typstPdfGenerator,
    });

    // Crear Admin y Cooperativas A / B
    const adminSignUp = await auth.api.signUpEmail({
      body: {
        email: 'admin@gobuss.ec',
        password: 'AdminPassword123!',
        name: 'Admin',
        username: 'admin',
      },
    });
    await db
      .update(schema.user)
      .set({ role: 'ADMIN', cedula: 'admin' })
      .where(eq(schema.user.id, adminSignUp.user.id));

    const adminLogin = await req('/api/auth/sign-in/username', {
      method: 'POST',
      body: JSON.stringify({ username: 'admin', password: 'AdminPassword123!' }),
    });
    adminCookies = extractCookies(adminLogin);
    expect(adminLogin.status).toBe(200);

    // Crear Cooperativa A y B y aprobarlas
    for (const coop of [
      { ruc: '9900000000001', nombre: 'Norte QA', correo: 'norte@test.ec' },
      { ruc: '9900000000002', nombre: 'Sur QA', correo: 'sur@test.ec' },
    ]) {
      const cRes = await req(
        '/api/cooperativas',
        {
          method: 'POST',
          body: JSON.stringify({
            ruc: coop.ruc,
            nombre: coop.nombre,
            direccion: 'Terminal Central',
            correo: coop.correo,
            clave: 'CoopPassword123!',
          }),
        },
        adminCookies
      );
      expect(cRes.status).toBe(201);
      const apRes = await req(`/api/cooperativas/${coop.ruc}/aprobar`, { method: 'PATCH' }, adminCookies);
      expect(apRes.status).toBe(200);
    }

    const coopALogin = await req('/api/auth/sign-in/username', {
      method: 'POST',
      body: JSON.stringify({ username: '9900000000001', password: 'CoopPassword123!' }),
    });
    coopACookies = extractCookies(coopALogin);
    expect(coopALogin.status).toBe(200);

    // Ciudades + Ruta General + Ruta Final + Unidad + Conductor + Horario
    const c1 = await (await req('/api/rutas/ciudades', { method: 'POST', body: JSON.stringify({ nombre: 'Quito' }) }, adminCookies)).json() as { id: number };
    const c2 = await (await req('/api/rutas/ciudades', { method: 'POST', body: JSON.stringify({ nombre: 'Cuenca' }) }, adminCookies)).json() as { id: number };
    const rg = await (await req('/api/rutas/generales', { method: 'POST', body: JSON.stringify({ origenId: c1.id, destinoId: c2.id }) }, adminCookies)).json() as { id: number };
    const rf = await (await req('/api/rutas/cooperativas/9900000000001', { method: 'POST', body: JSON.stringify({ rutaGeneralId: rg.id, precio: 15 }) }, coopACookies)).json() as { id: number };
    ciudadQuitoId = c1.id;
    ciudadCuencaId = c2.id;
    rutaGeneralId = rg.id;
    rutaFinalAId = rf.id;
    const uni = await (await req('/api/cooperativas/9900000000001/unidades', { method: 'POST', body: JSON.stringify({ numero: 10, placa: 'PBA-1234', capacidad: 10 }) }, coopACookies)).json() as { id: number };

    const condRes = await req(
      '/api/cooperativas/9900000000001/conductores',
      {
        method: 'POST',
        body: JSON.stringify({ cedula: '1710000025', nombre: 'Conductor QA' }),
      },
      coopACookies
    );
    expect(condRes.status).toBe(201);
    const condData = (await condRes.json()) as { claveTemporal: string };
    conductorTempPass = condData.claveTemporal;

    const fechaFutura = new Date(Date.now() + 5 * 86400 * 1000).toISOString().slice(0, 10);
    const hRes = await req(
      '/api/horarios/cooperativas/9900000000001'.replace('/cooperativas/', '/cooperativa/'),
      {
        method: 'POST',
        body: JSON.stringify({
          rutaFinalId: rf.id,
          unidadId: uni.id,
          conductorCedula: '1710000025',
          fecha: fechaFutura,
          horaSalida: '08:00',
        }),
      },
      coopACookies
    );
    expect(hRes.status).toBe(201);
    const hArr = (await hRes.json()) as Array<{ id: number }>;
    horarioId = hArr[0].id;

    // Registrar dos pasajeros
    const p1 = await req('/api/registro/pasajero', {
      method: 'POST',
      body: JSON.stringify({
        cedula: '1710000009',
        nombres: 'Pasajero Uno',
        email: 'p1@test.ec',
        password: 'UserPassword123!',
      }),
    });
    expect(p1.status).toBe(201);
    pasajero1Cookies = extractCookies(p1);

    const p2 = await req('/api/registro/pasajero', {
      method: 'POST',
      body: JSON.stringify({
        cedula: '1710000017',
        nombres: 'Pasajero Dos',
        email: 'p2@test.ec',
        password: 'UserPassword123!',
      }),
    });
    expect(p2.status).toBe(201);
    pasajero2Cookies = extractCookies(p2);
    // Los pasajeros de las pruebas previas ya verificaron su correo (el flujo real se prueba al final)
    await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.role, 'USUARIO'));
  });

  test('aislamiento multi-cooperativa (Norte no puede leer ni modificar Sur)', async () => {
    const res = await req('/api/cooperativas/9900000000002/unidades', {}, coopACookies);
    expect(res.status).toBe(403);
  });

  test('conductor con clave temporal debe cambiarla antes de operar', async () => {
    const login = await req('/api/auth/sign-in/username', {
      method: 'POST',
      body: JSON.stringify({ username: '1710000025', password: conductorTempPass }),
    });
    expect(login.status).toBe(200);
    const tempCookies = extractCookies(login);

    const blocked = await req('/api/abordaje/mis-horarios', {}, tempCookies);
    expect(blocked.status).toBe(403);

    const changed = await req(
      '/api/cuenta/cambiar-clave-inicial',
      {
        method: 'POST',
        body: JSON.stringify({ claveActual: conductorTempPass, nuevaClave: 'NuevaClaveSegura2026!' }),
      },
      tempCookies
    );
    expect(changed.status).toBe(200);
    // Verificar que la clave anterior dejó de servir y la nueva emite sesión válida
    const oldLogin = await req('/api/auth/sign-in/username', {
      method: 'POST',
      body: JSON.stringify({ username: '1710000025', password: conductorTempPass }),
    });
    expect(oldLogin.status).not.toBe(200);

    const newLogin = await req('/api/auth/sign-in/username', {
      method: 'POST',
      body: JSON.stringify({ username: '1710000025', password: 'NuevaClaveSegura2026!' }),
    });
    expect(newLogin.status).toBe(200);
    conductorCookies = extractCookies(newLogin);

    const allowed = await req('/api/abordaje/mis-horarios', {}, conductorCookies);
    expect(allowed.status).toBe(200);
  });

  test('concurrencia de asientos (Redis Lock Lua): solo un pasajero obtiene el asiento 1', async () => {
    const [r1, r2] = await Promise.all([
      req('/api/reservas', { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [1] }) }, pasajero1Cookies),
      req('/api/reservas', { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [1] }) }, pasajero2Cookies),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);

    // Liberar si ganó pasajero 2 para dejar limpio para la compra de pasajero 1
    if (r2.status === 200) {
      await req('/api/reservas', { method: 'DELETE', body: JSON.stringify({ horarioId, asientosNumeros: [1] }) }, pasajero2Cookies);
      const r1Retry = await req('/api/reservas', { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [1] }) }, pasajero1Cookies);
      expect(r1Retry.status).toBe(200);
    }
  });

  test('emisión de boleto + PDF Typst en memoria + decodificación óptica QR + Wallet + Abordaje Anti-Replay', async () => {
    const buyRes = await req(
      '/api/boletos',
      { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [1] }) },
      pasajero1Cookies
    );
    expect(buyRes.status).toBe(201);
    const boleto = (await buyRes.json()) as { idBoleto: number; qrToken: string; monto: number };
    expect(boleto.monto).toBe(15);
    expect(boleto.qrToken.startsWith('GB1.')).toBe(true);

    // 1. Verificar PDF compilado por Typst
    const pdfRes = await req(`/api/boletos/${boleto.idBoleto}/pdf`, {}, pasajero1Cookies);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toBe('application/pdf');
    const pdfBytes = new Uint8Array(await pdfRes.arrayBuffer());
    expect(Buffer.from(pdfBytes.slice(0, 5)).toString()).toBe('%PDF-');
    expect(pdfBytes.length).toBeGreaterThan(2000);

    // 2. Verificar que el PNG del QR generado se lee ópticamente con jsQR y pasa firma Ed25519
    const pngBytes = await generateQrPng(boleto.qrToken);
    const decodedPng = PNG.sync.read(Buffer.from(pngBytes));
    const optical = jsQR(new Uint8ClampedArray(decodedPng.data), decodedPng.width, decodedPng.height);
    expect(optical?.data).toBe(boleto.qrToken);
    const cryptoCheck = verifyTicketToken(optical!.data, keys.publicKeyHex);
    expect(cryptoCheck.valid).toBe(true);

    // 3. Verificar Google Wallet metadata + Apple .pkpass ZIP en memoria
    const walletRes = await req(`/api/boletos/${boleto.idBoleto}/wallet`, {}, pasajero1Cookies);
    expect(walletRes.status).toBe(200);
    const pkpassRes = await req(`/api/boletos/${boleto.idBoleto}/wallet/apple.pkpass`, {}, pasajero1Cookies);
    expect(pkpassRes.status).toBe(200);
    const zipFiles = unzipSync(new Uint8Array(await pkpassRes.arrayBuffer()));
    expect(zipFiles['pass.json']).toBeDefined();
    expect(zipFiles['manifest.json']).toBeDefined();
    const passJson = JSON.parse(Buffer.from(zipFiles['pass.json']).toString());
    expect(passJson.barcodes[0].message).toBe(boleto.qrToken);

    // 4. Abordaje #1 -> 200 VALIDO, Abordaje #2 (duplicado) -> 409 YA_ABORDADO
    const scan1 = await req(
      '/api/abordaje/verificar',
      { method: 'POST', body: JSON.stringify({ qrToken: boleto.qrToken, horarioId }) },
      conductorCookies
    );
    expect(scan1.status).toBe(200);

    const scan2 = await req(
      '/api/abordaje/verificar',
      { method: 'POST', body: JSON.stringify({ qrToken: boleto.qrToken, horarioId }) },
      conductorCookies
    );
    expect(scan2.status).toBe(409);
  });

  test('boleto cancelado es rechazado al intentar abordar + reporte Typst PDF funciona', async () => {
    await req('/api/reservas', { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [2] }) }, pasajero2Cookies);
    const buy = await req('/api/boletos', { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [2] }) }, pasajero2Cookies);
    expect(buy.status).toBe(201);
    const b2 = (await buy.json()) as { idBoleto: number; qrToken: string };

    const cancel = await req(`/api/boletos/${b2.idBoleto}/cancelar`, { method: 'PATCH' }, pasajero2Cookies);
    expect(cancel.status).toBe(200);

    const scanCancelled = await req(
      '/api/abordaje/verificar',
      { method: 'POST', body: JSON.stringify({ qrToken: b2.qrToken, horarioId }) },
      conductorCookies
    );
    expect(scanCancelled.status).toBe(410);

    const repPdf = await req('/api/cooperativas/9900000000001/reportes/ventas-ruta/pdf', {}, coopACookies);
    expect(repPdf.status).toBe(200);
    const repBytes = new Uint8Array(await repPdf.arrayBuffer());
    expect(Buffer.from(repBytes.slice(0, 5)).toString()).toBe('%PDF-');
  });

  test('filtra salidas pasadas por hora y bloquea reserva/compra de viajes cuya hora ya pasó', async () => {
    const yesterday = new Date(Date.now() - 86400 * 1000).toISOString().slice(0, 10);
    const rfRow = await db.query.rutasFinales.findFirst();
    const uniRow = await db.query.unidades.findFirst();
    expect(rfRow).toBeDefined();
    expect(uniRow).toBeDefined();

    const [pastHorario] = await db
      .insert(schema.horarios)
      .values({
        rutaFinalId: rfRow!.id,
        unidadId: uniRow!.id,
        conductorCedula: '1710000025',
        fecha: yesterday,
        horaSalida: '08:00',
        activo: true,
      })
      .returning();

    await db.insert(schema.asientosHorario).values([
      { horarioId: pastHorario.id, numeroAsiento: 1, estado: 'DISPONIBLE' },
    ]);

    const rgRow = await db.query.rutasGenerales.findFirst();
    const searchPast = await req(
      `/api/horarios/search?fecha=${yesterday}&origenId=${rgRow!.origenId}&destinoId=${rgRow!.destinoId}`
    );
    expect(searchPast.status).toBe(200);
    const listPast = (await searchPast.json()) as Array<{ idHorario: number }>;
    expect(listPast.some((h) => h.idHorario === pastHorario.id)).toBe(false);

    const reservePast = await req(
      '/api/reservas',
      { method: 'POST', body: JSON.stringify({ horarioId: pastHorario.id, asientosNumeros: [1] }) },
      pasajero1Cookies
    );
    expect(reservePast.status).toBe(400);

    // Simular un lock previo y verificar que /boletos también bloquea si el viaje ya salió
    await locks.acquire(pastHorario.id, [1], (await db.query.user.findFirst({ where: eq(schema.user.username, '1710000009') }))!.id, 300);
    const buyPast = await req(
      '/api/boletos',
      { method: 'POST', body: JSON.stringify({ horarioId: pastHorario.id, asientosNumeros: [1] }) },
      pasajero1Cookies
    );
    expect(buyPast.status).toBe(400);

    // Probar filtro por hora en el MISMO día (00:01 oculto vs 23:59 visible) y parámetro horaMin
    const { getNowInEcuador } = await import('../utils/datetime');
    const todayEc = getNowInEcuador().fecha;
    const [todayPast] = await db
      .insert(schema.horarios)
      .values({ rutaFinalId: rfRow!.id, unidadId: uniRow!.id, conductorCedula: '1710000025', fecha: todayEc, horaSalida: '00:01', activo: true })
      .returning();
    const [todayFuture] = await db
      .insert(schema.horarios)
      .values({ rutaFinalId: rfRow!.id, unidadId: uniRow!.id, conductorCedula: '1710000025', fecha: todayEc, horaSalida: '23:59', activo: true })
      .returning();
    await db.insert(schema.asientosHorario).values([
      { horarioId: todayPast.id, numeroAsiento: 1, estado: 'DISPONIBLE' },
      { horarioId: todayFuture.id, numeroAsiento: 1, estado: 'DISPONIBLE' },
    ]);

    const searchToday = await req(
      `/api/horarios/search?fecha=${todayEc}&origenId=${rgRow!.origenId}&destinoId=${rgRow!.destinoId}`
    );
    expect(searchToday.status).toBe(200);
    const listToday = (await searchToday.json()) as Array<{ idHorario: number }>;
    expect(listToday.some((h) => h.idHorario === todayPast.id)).toBe(false);
    expect(listToday.some((h) => h.idHorario === todayFuture.id)).toBe(true);
  });

  test('permite 4 salidas sucesivas por día en modo recurrente y bloquea colisión de unidad', async () => {
    const rfRow = await db.query.rutasFinales.findFirst();
    const uniRow = await db.query.unidades.findFirst();

    // Buscar un lunes futuro y el día siguiente (martes): Lunes=1, Martes=2
    const d1 = new Date('2027-03-01T12:00:00Z'); // Lunes
    const f1 = d1.toISOString().slice(0, 10);
    const f2 = '2027-03-02'; // Martes

    const batchRes = await req(
      '/api/horarios/cooperativa/9900000000001',
      {
        method: 'POST',
        body: JSON.stringify({
          rutaFinalId: rfRow!.id,
          unidadId: uniRow!.id,
          conductorCedula: '1710000025',
          fecha: f1,
          isRecurrente: true,
          fechaFin: f2,
          diasSemana: [1, 2],
          salidasDia: [
            { horaSalida: '06:00' },
            { horaSalida: '10:00' },
            { horaSalida: '14:00' },
            { horaSalida: '18:00' },
          ],
        }),
      },
      coopACookies
    );
    expect(batchRes.status).toBe(201);
    const createdBatch = (await batchRes.json()) as Array<{ id: number; fecha: string; horaSalida: string }>;
    expect(createdBatch.length).toBe(8); // 2 días x 4 viajes/día

    // Intentar duplicar la misma unidad en una hora ya ocupada -> 409 Conflict
    const collisionRes = await req(
      '/api/horarios/cooperativa/9900000000001',
      {
        method: 'POST',
        body: JSON.stringify({
          rutaFinalId: rfRow!.id,
          unidadId: uniRow!.id,
          conductorCedula: '1710000025',
          fecha: f1,
          horaSalida: '10:00',
        }),
      },
      coopACookies
    );
    expect(collisionRes.status).toBe(409);
  });

  test('seguridad: bloquea sign-up directo, oculta holderId, limita a 4 asientos acumulados y valida fechas de reportes', async () => {
    // 1. Bloqueo de registro directo Better Auth con inyección de privilegios
    const directSignUp = await req('/api/auth/sign-up/email', {
      method: 'POST',
      body: JSON.stringify({
        email: 'atacante@test.ec',
        password: 'Password123!',
        name: 'Atacante',
        username: 'atacante01',
        role: 'ADMIN',
        cooperativaRuc: '9900000000001',
      }),
    });
    expect(directSignUp.status).toBe(403);

    // 2. Esquema rechaza >4 asientos y asientos duplicados
    const overLimitSingle = await req(
      '/api/reservas',
      { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [3, 4, 5, 6, 7] }) },
      pasajero1Cookies
    );
    expect(overLimitSingle.status).toBe(400);

    const duplicatedSeats = await req(
      '/api/reservas',
      { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [3, 3] }) },
      pasajero1Cookies
    );
    expect(duplicatedSeats.status).toBe(400);

    // 3. Anti-acaparamiento secuencial: 2 + 2 permitidos, el 5.º asiento bloqueado
    const rFirst = await req(
      '/api/reservas',
      { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [3, 4] }) },
      pasajero1Cookies
    );
    expect(rFirst.status).toBe(200);

    const rSecond = await req(
      '/api/reservas',
      { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [5, 6] }) },
      pasajero1Cookies
    );
    expect(rSecond.status).toBe(200);

    const rFifth = await req(
      '/api/reservas',
      { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [7] }) },
      pasajero1Cookies
    );
    expect(rFifth.status).toBe(400);

    const buyFive = await req(
      '/api/boletos',
      { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [3, 4, 5, 6, 7] }) },
      pasajero1Cookies
    );
    expect(buyFive.status).toBe(400);

    // 4. Privacidad en snapshot de asientos: nunca expone holderId y solo marca esMio al dueño
    const snapAnonRes = await req(`/api/horarios/${horarioId}/asientos`);
    expect(snapAnonRes.status).toBe(200);
    const snapAnon = (await snapAnonRes.json()) as Array<Record<string, unknown>>;
    expect(snapAnon.every((s) => !('holderId' in s))).toBe(true);
    const seat3Anon = snapAnon.find((s) => s.numeroAsiento === 3);
    expect(seat3Anon?.estado).toBe('RESERVADO');
    expect(seat3Anon?.esMio).toBe(false);

    const snapOwnerRes = await req(`/api/horarios/${horarioId}/asientos`, {}, pasajero1Cookies);
    expect(snapOwnerRes.status).toBe(200);
    const snapOwner = (await snapOwnerRes.json()) as Array<Record<string, unknown>>;
    expect(snapOwner.every((s) => !('holderId' in s))).toBe(true);
    expect(snapOwner.find((s) => s.numeroAsiento === 3)?.esMio).toBe(true);

    const snapOtherRes = await req(`/api/horarios/${horarioId}/asientos`, {}, pasajero2Cookies);
    expect(snapOtherRes.status).toBe(200);
    const snapOther = (await snapOtherRes.json()) as Array<Record<string, unknown>>;
    expect(snapOther.every((s) => !('holderId' in s))).toBe(true);
    expect(snapOther.find((s) => s.numeroAsiento === 3)?.esMio).toBe(false);

    // Liberar los 4 asientos al terminar
    const relRes = await req(
      '/api/reservas',
      { method: 'DELETE', body: JSON.stringify({ horarioId, asientosNumeros: [3, 4, 5, 6] }) },
      pasajero1Cookies
    );
    expect(relRes.status).toBe(200);

    // 5. Validación de fechas en reportes de cooperativa
    const badDateFormat = await req(
      '/api/cooperativas/9900000000001/reportes/ventas-fecha?inicio=invalid&fin=2026-12-31',
      {},
      coopACookies
    );
    expect(badDateFormat.status).toBe(400);

    const invertedRange = await req(
      '/api/cooperativas/9900000000001/reportes/ocupacion-horario?inicio=2026-12-31&fin=2026-01-01',
      {},
      coopACookies
    );
    expect(invertedRange.status).toBe(400);

    const validRange = await req(
      '/api/cooperativas/9900000000001/reportes/ventas-fecha?inicio=2026-01-01&fin=2026-12-31',
      {},
      coopACookies
    );
    expect(validRange.status).toBe(200);
  });

  test('tarifas con centavos exactos, rechazo de duplicados y edición exclusiva para ADMIN', async () => {
    // 1. Ruta cooperativa duplicada -> 409
    const dupFinal = await req(
      '/api/rutas/cooperativas/9900000000001',
      { method: 'POST', body: JSON.stringify({ rutaGeneralId, precio: 15 }) },
      coopACookies
    );
    expect(dupFinal.status).toBe(409);

    // 2. Ruta general duplicada -> 409
    const dupGen = await req(
      '/api/rutas/generales',
      { method: 'POST', body: JSON.stringify({ origenId: ciudadQuitoId, destinoId: ciudadCuencaId }) },
      adminCookies
    );
    expect(dupGen.status).toBe(409);

    // 3. Cooperativa no puede editar ni eliminar una ruta ya creada -> 403
    const coopPut = await req(
      `/api/rutas/cooperativas/9900000000001/${rutaFinalAId}`,
      { method: 'PUT', body: JSON.stringify({ precio: 3.35 }) },
      coopACookies
    );
    expect(coopPut.status).toBe(403);

    const coopDel = await req(
      `/api/rutas/cooperativas/9900000000001/${rutaFinalAId}`,
      { method: 'DELETE' },
      coopACookies
    );
    expect(coopDel.status).toBe(403);

    // 4. Crear nueva ruta con tarifa exacta de centavos (3.35) y editarla como ADMIN
    const siRes = await req(
      '/api/rutas/ciudades',
      { method: 'POST', body: JSON.stringify({ nombre: 'Santa Isabel', latitud: -3.274, longitud: -79.315 }) },
      adminCookies
    );
    expect(siRes.status).toBe(201);
    const siCity = (await siRes.json()) as { id: number };

    const newGenRes = await req(
      '/api/rutas/generales',
      { method: 'POST', body: JSON.stringify({ origenId: ciudadCuencaId, destinoId: siCity.id }) },
      adminCookies
    );
    expect(newGenRes.status).toBe(201);
    const newGen = (await newGenRes.json()) as { id: number };

    const newFinRes = await req(
      '/api/rutas/cooperativas/9900000000001',
      { method: 'POST', body: JSON.stringify({ rutaGeneralId: newGen.id, precio: 325 }) },
      coopACookies
    );
    expect(newFinRes.status).toBe(201);
    const newFin = (await newFinRes.json()) as { id: number };

    const adminPut = await req(
      `/api/rutas/cooperativas/9900000000001/${newFin.id}`,
      { method: 'PUT', body: JSON.stringify({ precio: 3.35 }) },
      adminCookies
    );
    expect(adminPut.status).toBe(200);
    const updatedFin = (await adminPut.json()) as { precio: number };
    expect(updatedFin.precio).toBe(3.35);

    // 5. Edición de ciudad: 403 para cooperativa, 200 para ADMIN
    const coopEditCity = await req(
      `/api/rutas/ciudades/${siCity.id}`,
      { method: 'PUT', body: JSON.stringify({ nombre: 'Santa Isabel Azuay' }) },
      coopACookies
    );
    expect(coopEditCity.status).toBe(403);

    const adminEditCity = await req(
      `/api/rutas/ciudades/${siCity.id}`,
      { method: 'PUT', body: JSON.stringify({ nombre: 'Santa Isabel Azuay', latitud: -3.275, longitud: -79.316 }) },
      adminCookies
    );
    expect(adminEditCity.status).toBe(200);
    const updatedCity = (await adminEditCity.json()) as { nombre: string; latitud: number };
    expect(updatedCity.nombre).toBe('Santa Isabel Azuay');
    expect(updatedCity.latitud).toBe(-3.275);
  });
  test('seguridad: idempotencia atada al usuario, cancelación concurrente única y límite de sincronización', async () => {
    const key = 'clave-compartida-1';
    await req('/api/reservas', { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [3] }) }, pasajero2Cookies);
    const buy = await req(
      '/api/boletos',
      { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [3], idempotencyKey: key }) },
      pasajero2Cookies
    );
    expect(buy.status).toBe(201);
    const owned = (await buy.json()) as { idBoleto: number; qrToken: string };

    // Otro usuario con la misma clave NO debe recibir el boleto (ni el QR) ajeno
    const steal = await req(
      '/api/boletos',
      { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [4], idempotencyKey: key }) },
      pasajero1Cookies
    );
    expect(steal.status).not.toBe(200);
    expect(steal.status).not.toBe(201);
    expect(JSON.stringify(await steal.json())).not.toContain(owned.qrToken);

    // El mismo usuario sí recibe su boleto de forma idempotente
    const replay = await req(
      '/api/boletos',
      { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [3], idempotencyKey: key }) },
      pasajero2Cookies
    );
    expect(replay.status).toBe(200);
    expect(((await replay.json()) as { idBoleto: number }).idBoleto).toBe(owned.idBoleto);

    // Cancelaciones simultáneas: solo una prospera (evita doble reembolso)
    const [c1, c2] = await Promise.all([
      req(`/api/boletos/${owned.idBoleto}/cancelar`, { method: 'PATCH' }, pasajero2Cookies),
      req(`/api/boletos/${owned.idBoleto}/cancelar`, { method: 'PATCH' }, pasajero2Cookies),
    ]);
    expect([c1.status, c2.status].sort()).toEqual([200, 409]);

    // Sincronización offline acotada
    const evento = { qrToken: owned.qrToken, horarioId, scannedAt: new Date().toISOString() };
    const tooMany = await req(
      '/api/abordaje/sincronizar',
      { method: 'POST', body: JSON.stringify({ eventos: Array.from({ length: 501 }, () => evento) }) },
      conductorCookies
    );
    expect(tooMany.status).toBe(400);
    const badDate = await req(
      '/api/abordaje/verificar',
      { method: 'POST', body: JSON.stringify({ qrToken: owned.qrToken, scannedAt: 'no-es-fecha' }) },
      conductorCookies
    );
    expect(badDate.status).toBe(400);
  });
  test('seguridad: cédula inválida rechazada, celular cifrado en reposo y bloqueo por intentos de login', async () => {
    const bad = await req('/api/registro/pasajero', {
      method: 'POST',
      body: JSON.stringify({ cedula: '1710000008', nombres: 'Dígito Malo', email: 'malo@test.ec', password: 'UserPassword123!' }),
    });
    expect(bad.status).toBe(400);

    const ok = await req('/api/registro/pasajero', {
      method: 'POST',
      body: JSON.stringify({
        cedula: '0100000009',
        nombres: 'Con Celular',
        email: 'cel@test.ec',
        celular: '0991112233',
        password: 'UserPassword123!',
      }),
    });
    expect(ok.status).toBe(201);
    const row = await db.query.user.findFirst({ where: eq(schema.user.email, 'cel@test.ec') });
    expect(row?.celular).toBe('0991112233'); // sin DATA_ENCRYPTION_KEY queda en claro (compatibilidad)

    // Con clave configurada el celular se guarda cifrado y la API lo devuelve descifrado
    const encApp = createApp({
      db,
      auth: createAuth(db, { ...config, dataEncryptionKey: 'c3'.repeat(32) }),
      config: { ...config, dataEncryptionKey: 'c3'.repeat(32) },
      locks: new MemorySeatLockManager(),
      realtime: new RealtimeHub(),
      emailQueue: new MemoryEmailQueue(config),
      payment: new SimulatedPaymentGateway(),
      pdf: typstPdfGenerator,
    });
    const created = await encApp.request('/api/cooperativas/9900000000001/ayudantes', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: coopACookies },
      body: JSON.stringify({ cedula: '1710000009', nombres: 'Ayudante Cifrado', celular: '0987654321' }),
    });
    expect(created.status).toBe(201);
    expect(((await created.json()) as { celular: string }).celular).toBe('0987654321');
    const stored = await db.query.ayudantes.findFirst({ where: eq(schema.ayudantes.cedula, '1710000009') });
    expect(stored?.celular).toStartWith('enc:v1:');
    expect(stored?.celular).not.toContain('0987654321');
    const listed = await encApp.request('/api/cooperativas/9900000000001/ayudantes', {
      headers: { cookie: coopACookies },
    });
    const listedRows = (await listed.json()) as Array<{ cedula: string; celular: string }>;
    expect(listedRows.find((r) => r.cedula === '1710000009')?.celular).toBe('0987654321');

    // Bloqueo por cuenta: tras 8 intentos fallidos el siguiente recibe 429
    let last = 0;
    for (let i = 0; i < 10; i++) {
      const r = await req('/api/auth/sign-in/username', {
        method: 'POST',
        headers: { 'cf-connecting-ip': `198.51.100.${i + 1}` }, // IPs distintas: solo el límite por cuenta aplica
        body: JSON.stringify({ username: 'victima-lockout', password: 'incorrecta-123' }),
      });
      last = r.status;
    }
    expect(last).toBe(429);
  });
  test('correo: compra bloqueada hasta verificar, enlace de verificación y recuperación de clave', async () => {
    const sent: Array<{ toEmail: string; subject: string; bodyHtml: string }> = [];
    const mailAuth = createAuth(db, config, { sendEmail: async (m) => void sent.push(m) });
    const mailApp = createApp({
      db,
      auth: mailAuth,
      config,
      locks: new MemorySeatLockManager(),
      realtime: new RealtimeHub(),
      emailQueue: new MemoryEmailQueue(config),
      payment: new SimulatedPaymentGateway(),
      pdf: typstPdfGenerator,
    });
    const call = (path: string, init: RequestInit = {}, cookies = '') => {
      const headers = new Headers(init.headers);
      if (cookies) headers.set('cookie', cookies);
      if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
      return mailApp.request(path, { ...init, headers });
    };

    const reg = await call('/api/registro/pasajero', {
      method: 'POST',
      body: JSON.stringify({ cedula: '1710000025', nombres: 'Verifica Correo', email: 'verifica@test.ec', password: 'ClaveVieja123!' }),
    });
    // 1710000025 ya es del conductor de pruebas: usar otra cédula válida
    expect(reg.status).toBe(409);

    const reg2 = await call('/api/registro/pasajero', {
      method: 'POST',
      body: JSON.stringify({ cedula: '1710000033', nombres: 'Verifica Correo', email: 'verifica@test.ec', password: 'ClaveVieja123!' }),
    });
    expect(reg2.status).toBe(201);
    const cookies = extractCookies(reg2);

    // 1. Sin verificar no puede reservar ni comprar
    const blocked = await call('/api/reservas', { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [4] }) }, cookies);
    expect(blocked.status).toBe(403);
    expect(((await blocked.json()) as { code: string }).code).toBe('EMAIL_NOT_VERIFIED');
    const perfil = await call('/api/cuenta/perfil', {}, cookies);
    expect(((await perfil.json()) as { emailVerified: boolean }).emailVerified).toBe(false);

    // 2. El registro envió el enlace de verificación; al abrirlo queda verificado
    const verifMail = sent.find((m) => m.toEmail === 'verifica@test.ec' && /verifica/i.test(m.subject));
    expect(verifMail).toBeDefined();
    const verifyUrl = /href="([^"]+verify-email[^"]+)"/.exec(verifMail!.bodyHtml)![1].replace(/&amp;/g, '&');
    const verified = await call(new URL(verifyUrl).pathname + new URL(verifyUrl).search);
    expect([200, 302]).toContain(verified.status);
    const row = await db.query.user.findFirst({ where: eq(schema.user.email, 'verifica@test.ec') });
    expect(row?.emailVerified).toBe(true);

    const allowed = await call('/api/reservas', { method: 'POST', body: JSON.stringify({ horarioId, asientosNumeros: [4] }) }, cookies);
    expect(allowed.status).toBe(200);

    // 3. Recuperación de clave: el enlace funciona una vez y cambia la contraseña
    const reqReset = await call('/api/auth/request-password-reset', {
      method: 'POST',
      body: JSON.stringify({ email: 'verifica@test.ec', redirectTo: '/restablecer' }),
    });
    expect(reqReset.status).toBe(200);
    const resetMail = sent.find((m) => /Restablece/i.test(m.subject));
    expect(resetMail).toBeDefined();
    const token = /reset-password\/([A-Za-z0-9_-]+)/.exec(resetMail!.bodyHtml)![1];

    const weak = await call('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ newPassword: 'corta', token }) });
    expect(weak.status).toBe(400);
    const done = await call('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ newPassword: 'ClaveNueva456!', token }) });
    expect(done.status).toBe(200);
    const reuse = await call('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ newPassword: 'OtraClave789!', token }) });
    expect(reuse.status).toBe(400);

    const oldLogin = await call('/api/auth/sign-in/username', { method: 'POST', body: JSON.stringify({ username: '1710000033', password: 'ClaveVieja123!' }) });
    expect(oldLogin.status).toBeGreaterThanOrEqual(400);
    const newLogin = await call('/api/auth/sign-in/username', { method: 'POST', body: JSON.stringify({ username: '1710000033', password: 'ClaveNueva456!' }) });
    expect(newLogin.status).toBe(200);

    // 4. Límite de correos por destinatario (cuota gratuita de Brevo)
    let last = 0;
    for (let i = 0; i < 4; i++) {
      const r = await call('/api/auth/send-verification-email', { method: 'POST', body: JSON.stringify({ email: 'otro-limite@test.ec' }) });
      last = r.status;
    }
    expect(last).toBe(429);
  });
});
