import { and, eq, inArray } from 'drizzle-orm';
import { signTicketPayload } from '@gobuss/shared';
import { loadConfig, type AppConfig } from '../config/env';
import { openDatabase, schema, type AppDatabase } from './index';
import { ensureSchema } from './ensure-schema';
import { createAuth, type AuthInstance } from '../auth';
import { getNowInEcuador } from '../utils/datetime';

function resolveSeedPassword(
  envKey: string,
  isLocalPglite: boolean
): { password: string; generated: boolean } {
  const fromEnv = process.env[envKey]?.trim();
  if (fromEnv && fromEnv.length >= 12) return { password: fromEnv, generated: false };
  if (isLocalPglite) {
    return {
      password: `Dev-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}!`,
      generated: true,
    };
  }
  throw new Error(
    `Falta ${envKey} (mín. 12 caracteres) para ejecutar seed-qa sobre una base PostgreSQL remota.`
  );
}

export async function seedQaData(
  db: AppDatabase,
  auth: AuthInstance,
  config?: AppConfig,
  isLocalPglite = false
): Promise<void> {
  const effectiveConfig = config ?? loadConfig(process.env);
  const generatedLocalCredentials: Array<{
    role: string;
    username: string;
    email: string;
    password: string;
  }> = [];

  const ensureUser = async (params: {
    username: string;
    email: string;
    name: string;
    passwordEnv: string;
    role: 'ADMIN' | 'COOPERATIVA' | 'CONDUCTOR' | 'USUARIO';
    cooperativaRuc?: string;
    cedula?: string;
  }) => {
    const existing = await db.query.user.findFirst({ where: eq(schema.user.username, params.username) });
    if (existing) return existing.id;

    const { password, generated } = resolveSeedPassword(params.passwordEnv, isLocalPglite);
    const res = await auth.api.signUpEmail({
      body: {
        email: params.email,
        password,
        name: params.name,
        username: params.username,
      },
    });
    if (!res?.user?.id) throw new Error(`No se pudo crear ${params.username}`);
    await db
      .update(schema.user)
      .set({
        role: params.role,
        cooperativaRuc: params.cooperativaRuc ?? null,
        cedula: params.cedula ?? params.username,
        mustChangePassword: false,
        emailVerified: true, // cuentas semilla de QA
      })
      .where(eq(schema.user.id, res.user.id));

    if (isLocalPglite && generated) {
      generatedLocalCredentials.push({
        role: params.role,
        username: params.username,
        email: params.email,
        password,
      });
    }
    return res.user.id;
  };

  await ensureUser({
    username: 'admin',
    email: 'admin@gobussec.com',
    name: 'Administrador GoBuss',
    passwordEnv: 'SEED_ADMIN_PASSWORD',
    role: 'ADMIN',
  });

  // Cooperativas Norte y Sur aprobadas
  await db
    .insert(schema.cooperativas)
    .values([
      {
        ruc: '9900000000001',
        nombre: 'Cooperativa Norte Express',
        direccion: 'Terminal Carcelén, Quito',
        correo: 'norte@gobussec.com',
        telefono: '022471000',
        estado: 'APROBADA',
        activo: true,
      },
      {
        ruc: '9900000000002',
        nombre: 'Cooperativa Sur Turística',
        direccion: 'Terminal Terrestre, Cuenca',
        correo: 'sur@gobussec.com',
        telefono: '072841000',
        estado: 'APROBADA',
        activo: true,
      },
    ])
    .onConflictDoNothing();

  await ensureUser({
    username: '9900000000001',
    email: 'norte@gobussec.com',
    name: 'Cooperativa Norte Express',
    passwordEnv: 'SEED_COOP_PASSWORD',
    role: 'COOPERATIVA',
    cooperativaRuc: '9900000000001',
  });

  await ensureUser({
    username: '9900000000002',
    email: 'sur@gobussec.com',
    name: 'Cooperativa Sur Turística',
    passwordEnv: 'SEED_COOP_SUR_PASSWORD',
    role: 'COOPERATIVA',
    cooperativaRuc: '9900000000002',
  });

  const pasajeroId = await ensureUser({
    username: '9900000001',
    email: 'pasajero1@gobussec.com',
    name: 'Andrea Villavicencio',
    passwordEnv: 'SEED_USER_PASSWORD',
    role: 'USUARIO',
    cedula: '9900000001',
  });

  const condUserId = await ensureUser({
    username: '9900000003',
    email: 'conductor@gobussec.com',
    name: 'Carlos Mendoza',
    passwordEnv: 'SEED_DRIVER_PASSWORD',
    role: 'CONDUCTOR',
    cooperativaRuc: '9900000000001',
    cedula: '9900000003',
  });

  await db
    .insert(schema.ciudades)
    .values([{ nombre: 'Quito' }, { nombre: 'Cuenca' }, { nombre: 'Guayaquil' }, { nombre: 'Ambato' }])
    .onConflictDoNothing();

  const ciudades = await db.select().from(schema.ciudades);
  const byCity = new Map(ciudades.map((c) => [c.nombre, c.id]));
  const quitoId = byCity.get('Quito')!;
  const cuencaId = byCity.get('Cuenca')!;
  const guayaquilId = byCity.get('Guayaquil')!;
  const ambatoId = byCity.get('Ambato')!;

  await db
    .insert(schema.rutasGenerales)
    .values([
      { origenId: quitoId, destinoId: cuencaId },
      { origenId: quitoId, destinoId: guayaquilId },
      { origenId: quitoId, destinoId: ambatoId },
      { origenId: cuencaId, destinoId: guayaquilId },
      { origenId: guayaquilId, destinoId: quitoId },
    ])
    .onConflictDoNothing();

  const rgList = await db.select().from(schema.rutasGenerales);
  const findRg = (ori: number, dst: number) =>
    rgList.find((r) => r.origenId === ori && r.destinoId === dst)!;

  const ensureRutaFinal = async (coopRuc: string, rutaGeneralId: number, precio: number) => {
    const existing = await db.query.rutasFinales.findFirst({
      where: and(
        eq(schema.rutasFinales.cooperativaRuc, coopRuc),
        eq(schema.rutasFinales.rutaGeneralId, rutaGeneralId)
      ),
    });
    if (existing) return existing;
    const [created] = await db
      .insert(schema.rutasFinales)
      .values({ cooperativaRuc: coopRuc, rutaGeneralId, precio })
      .returning();
    return created;
  };

  const rfNorteCuenca = await ensureRutaFinal('9900000000001', findRg(quitoId, cuencaId).id, 15.0);
  const rfSurCuenca = await ensureRutaFinal('9900000000002', findRg(quitoId, cuencaId).id, 18.5);
  const rfNorteGye = await ensureRutaFinal('9900000000001', findRg(quitoId, guayaquilId).id, 12.0);
  const rfSurGye = await ensureRutaFinal('9900000000002', findRg(quitoId, guayaquilId).id, 14.5);
  const rfNorteAmb = await ensureRutaFinal('9900000000001', findRg(quitoId, ambatoId).id, 6.5);
  const rfSurCuencaGye = await ensureRutaFinal('9900000000002', findRg(cuencaId, guayaquilId).id, 9.5);

  const ensureUnidad = async (
    coopRuc: string,
    numero: number,
    placa: string,
    marca: string,
    modelo: string,
    capacidad: number
  ) => {
    const existing = await db.query.unidades.findFirst({
      where: and(eq(schema.unidades.cooperativaRuc, coopRuc), eq(schema.unidades.numero, numero)),
    });
    if (existing) return existing;
    const [created] = await db
      .insert(schema.unidades)
      .values({ cooperativaRuc: coopRuc, numero, placa, marca, modelo, capacidad })
      .returning();
    return created;
  };

  const busNorte12 = await ensureUnidad('9900000000001', 12, 'PBA-4512', 'Hino', 'AK', 40);
  const busNorte24 = await ensureUnidad('9900000000001', 24, 'PBY-8821', 'Mercedes-Benz', 'O500', 36);
  const busSur07 = await ensureUnidad('9900000000002', 7, 'ABA-3109', 'Scania', 'K410', 32);
  const busSur19 = await ensureUnidad('9900000000002', 19, 'GTY-6402', 'Volvo', 'B290R', 40);

  await db
    .insert(schema.conductores)
    .values({
      cedula: '9900000003',
      userId: condUserId,
      cooperativaRuc: '9900000000001',
      nombre: 'Carlos Mendoza',
      celular: '0991112233',
      rutaAsignadaId: rfNorteCuenca.id,
      unidadAsignadaId: busNorte12.id,
    })
    .onConflictDoNothing();

  const { fecha: today } = getNowInEcuador();
  const baseDate = new Date(`${today}T12:00:00Z`);
  const shiftDays = (days: number) => {
    const d = new Date(baseDate);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };

  const ensureHorario = async (params: {
    rutaFinal: typeof rfNorteCuenca;
    unidad: typeof busNorte12;
    fecha: string;
    horaSalida: string;
    occupiedCount?: number;
  }) => {
    const existing = await db.query.horarios.findFirst({
      where: and(
        eq(schema.horarios.rutaFinalId, params.rutaFinal.id),
        eq(schema.horarios.unidadId, params.unidad.id),
        eq(schema.horarios.fecha, params.fecha),
        eq(schema.horarios.horaSalida, params.horaSalida)
      ),
    });
    if (existing) return existing;

    const [created] = await db
      .insert(schema.horarios)
      .values({
        rutaFinalId: params.rutaFinal.id,
        unidadId: params.unidad.id,
        conductorCedula: '9900000003',
        fecha: params.fecha,
        horaSalida: params.horaSalida,
      })
      .returning();

    const occ = Math.min(params.unidad.capacidad - 2, params.occupiedCount ?? 0);
    const seats = Array.from({ length: params.unidad.capacidad }, (_, i) => ({
      horarioId: created.id,
      numeroAsiento: i + 1,
      estado: i < occ ? 'OCUPADO' : 'DISPONIBLE',
    }));
    await db.insert(schema.asientosHorario).values(seats);
    return created;
  };

  // Salidas variadas con distintos buses, precios, cooperativas y disponibilidad (incluye "Quedan 5")
  const d0 = today;
  const d1 = shiftDays(1);
  const d2 = shiftDays(2);

  const hCuenca1 = await ensureHorario({
    rutaFinal: rfNorteCuenca,
    unidad: busNorte12,
    fecha: d0,
    horaSalida: '18:30',
    occupiedCount: 16, // 24 libres
  });
  const hCuenca2 = await ensureHorario({
    rutaFinal: rfSurCuenca,
    unidad: busSur07,
    fecha: d0,
    horaSalida: '21:15',
    occupiedCount: 27, // 5 libres (alerta "Quedan 5")
  });
  await ensureHorario({
    rutaFinal: rfNorteCuenca,
    unidad: busNorte24,
    fecha: d0,
    horaSalida: '22:45',
    occupiedCount: 9,
  });

  const hGye1 = await ensureHorario({
    rutaFinal: rfNorteGye,
    unidad: busNorte24,
    fecha: d0,
    horaSalida: '17:00',
    occupiedCount: 31, // 5 libres
  });
  await ensureHorario({
    rutaFinal: rfSurGye,
    unidad: busSur19,
    fecha: d0,
    horaSalida: '20:30',
    occupiedCount: 14,
  });
  await ensureHorario({
    rutaFinal: rfNorteAmb,
    unidad: busNorte12,
    fecha: d0,
    horaSalida: '16:15',
    occupiedCount: 18,
  });

  // Mañana y pasado mañana
  const hTomorrowCuenca = await ensureHorario({
    rutaFinal: rfSurCuenca,
    unidad: busSur07,
    fecha: d1,
    horaSalida: '07:30',
    occupiedCount: 18,
  });
  await ensureHorario({
    rutaFinal: rfNorteCuenca,
    unidad: busNorte12,
    fecha: d1,
    horaSalida: '10:00',
    occupiedCount: 12,
  });
  await ensureHorario({
    rutaFinal: rfNorteGye,
    unidad: busNorte24,
    fecha: d1,
    horaSalida: '09:00',
    occupiedCount: 22,
  });
  await ensureHorario({
    rutaFinal: rfSurGye,
    unidad: busSur19,
    fecha: d1,
    horaSalida: '15:45',
    occupiedCount: 8,
  });
  await ensureHorario({
    rutaFinal: rfSurCuencaGye,
    unidad: busSur07,
    fecha: d1,
    horaSalida: '11:30',
    occupiedCount: 11,
  });
  await ensureHorario({
    rutaFinal: rfNorteCuenca,
    unidad: busNorte24,
    fecha: d2,
    horaSalida: '08:15',
    occupiedCount: 6,
  });

  // Ventas demo en los últimos 14 días para métricas y gráficos reales en Dashboard
  const demoSales: Array<{
    key: string;
    horarioId: number;
    coopRuc: string;
    ori: string;
    dst: string;
    fechaViaje: string;
    hora: string;
    asientos: number[];
    monto: number;
    daysAgo: number;
  }> = [
    { key: 'demo-v2-w2-01', horarioId: hCuenca1.id, coopRuc: '9900000000001', ori: 'Quito', dst: 'Cuenca', fechaViaje: d0, hora: '18:30', asientos: [1, 2], monto: 30, daysAgo: 12 },
    { key: 'demo-v2-w2-02', horarioId: hGye1.id, coopRuc: '9900000000001', ori: 'Quito', dst: 'Guayaquil', fechaViaje: d0, hora: '17:00', asientos: [3, 4, 5], monto: 36, daysAgo: 10 },
    { key: 'demo-v2-w2-03', horarioId: hCuenca2.id, coopRuc: '9900000000002', ori: 'Quito', dst: 'Cuenca', fechaViaje: d0, hora: '21:15', asientos: [1, 2], monto: 37, daysAgo: 9 },
    { key: 'demo-v2-w1-01', horarioId: hCuenca1.id, coopRuc: '9900000000001', ori: 'Quito', dst: 'Cuenca', fechaViaje: d0, hora: '18:30', asientos: [3, 4], monto: 30, daysAgo: 6 },
    { key: 'demo-v2-w1-02', horarioId: hGye1.id, coopRuc: '9900000000001', ori: 'Quito', dst: 'Guayaquil', fechaViaje: d0, hora: '17:00', asientos: [6, 7], monto: 24, daysAgo: 5 },
    { key: 'demo-v2-w1-03', horarioId: hTomorrowCuenca.id, coopRuc: '9900000000002', ori: 'Quito', dst: 'Cuenca', fechaViaje: d1, hora: '07:30', asientos: [1, 2, 3], monto: 55.5, daysAgo: 4 },
    { key: 'demo-v2-w1-04', horarioId: hCuenca2.id, coopRuc: '9900000000002', ori: 'Quito', dst: 'Cuenca', fechaViaje: d0, hora: '21:15', asientos: [3, 4], monto: 37, daysAgo: 3 },
    { key: 'demo-v2-w1-05', horarioId: hCuenca1.id, coopRuc: '9900000000001', ori: 'Quito', dst: 'Cuenca', fechaViaje: d0, hora: '18:30', asientos: [5, 6, 7], monto: 45, daysAgo: 2 },
    { key: 'demo-v2-w1-06', horarioId: hGye1.id, coopRuc: '9900000000001', ori: 'Quito', dst: 'Guayaquil', fechaViaje: d0, hora: '17:00', asientos: [8, 9], monto: 24, daysAgo: 1 },
    { key: 'demo-v2-w1-07', horarioId: hCuenca2.id, coopRuc: '9900000000002', ori: 'Quito', dst: 'Cuenca', fechaViaje: d0, hora: '21:15', asientos: [5, 6], monto: 37, daysAgo: 0 },
  ];

  for (const s of demoSales) {
    const existing = await db.query.boletos.findFirst({
      where: eq(schema.boletos.idempotencyKey, s.key),
    });
    if (existing) continue;

    const purchaseDate = new Date(Date.now() - s.daysAgo * 86400 * 1000);
    const jti = crypto.randomUUID();
    const qrToken = signTicketPayload(
      {
        v: 1,
        jti,
        bid: 0,
        hid: s.horarioId,
        ruc: s.coopRuc,
        ori: s.ori,
        dst: s.dst,
        fec: s.fechaViaje,
        hor: s.hora,
        s: s.asientos,
        ced: '9900000001',
        nom: 'Andrea Villavicencio',
        exp: Math.floor(Date.now() / 1000) + 7 * 86400,
      },
      effectiveConfig.ed25519PrivateKey
    );

    const [boleto] = await db
      .insert(schema.boletos)
      .values({
        jti,
        usuarioId: pasajeroId,
        usuarioCedula: '9900000001',
        horarioId: s.horarioId,
        fechaViaje: s.fechaViaje,
        fechaCompra: purchaseDate,
        cantidadAsientos: s.asientos.length,
        asientosJson: JSON.stringify(s.asientos),
        monto: s.monto,
        estado: 'EMITIDO',
        qrToken,
        paymentRef: `DEMO-${s.key.toUpperCase()}`,
        idempotencyKey: s.key,
      })
      .returning();

    await db
      .update(schema.asientosHorario)
      .set({ estado: 'OCUPADO', boletoId: boleto.id })
      .where(
        and(
          eq(schema.asientosHorario.horarioId, s.horarioId),
          inArray(schema.asientosHorario.numeroAsiento, s.asientos)
        )
      );
  }

  if (isLocalPglite && generatedLocalCredentials.length > 0) {
    console.log('\n🔑 Credenciales aleatorias generadas para esta base local PGlite (se muestran una sola vez):');
    for (const cred of generatedLocalCredentials) {
      console.log(`   - [${cred.role}] usuario=${cred.username} (${cred.email}) clave=${cred.password}`);
    }
    console.log('');
  }
}

if (import.meta.main) {
  const dbUrl = process.env.DATABASE_URL || 'pglite://./.data/pgdata';
  const isLocalPglite = dbUrl.startsWith('pglite://');
  const config = loadConfig({
    ...process.env,
    BETTER_AUTH_SECRET:
      process.env.BETTER_AUTH_SECRET || (isLocalPglite ? 'seed-only-secret-change-in-production-32chars' : ''),
  });
  openDatabase(config.databaseUrl)
    .then(async ({ db, close }) => {
      await ensureSchema(db);
      const auth = createAuth(db, config);
      await seedQaData(db, auth, config, isLocalPglite);
      console.log('✅ Seed demo GoBuss v2 completado');
      await close();
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
