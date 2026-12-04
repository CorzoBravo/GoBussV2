import { Hono } from 'hono';
import { and, count, desc, eq, gte, ilike, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CooperativaCreateSchema, CooperativaUpdateSchema } from '@gobuss/shared';
import { extractRows, schema } from '../db/pg';
import {
  createAuthMiddleware,
  ensureCoopAccess,
  requireRoles,
  type AppDeps,
  type AppEnv,
} from '../middleware/auth-guard';
import { getNowInEcuador } from '../utils/datetime';

function toEcuadorIsoDay(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Guayaquil',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function shiftIsoDay(isoDay: string, deltaDays: number): string {
  const d = new Date(`${isoDay}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function buildCooperativasRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const authMw = createAuthMiddleware(deps);

  // Directorio público mínimo de cooperativas aprobadas (para vitrina de confianza en landing)
  app.get('/cooperativas/publicas', async (c) => {
    const cached = await deps.edgeCache?.match(c.req.raw);
    if (cached) return cached;

    const rows = await deps.db
      .select({
        nombre: schema.cooperativas.nombre,
        direccion: schema.cooperativas.direccion,
      })
      .from(schema.cooperativas)
      .where(and(eq(schema.cooperativas.activo, true), eq(schema.cooperativas.estado, 'APROBADA')))
      .orderBy(schema.cooperativas.nombre);
    const res = c.json(rows);
    await deps.edgeCache?.put(c.req.raw, res, 300);
    return res;
  });

  // Dashboard KPIs consolidados + comparativa semanal + ocupación por ruta + próximas salidas
  app.get('/admin/dashboard', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const u = c.get('currentUser');
    const ruc = u.role === 'COOPERATIVA' ? u.cooperativaRuc : null;
    const { fecha: hoy } = getNowInEcuador();
    const curStart = shiftIsoDay(hoy, -6);
    const prevStart = shiftIsoDay(hoy, -13);
    const sinceTs = new Date(`${prevStart}T00:00:00-05:00`);

    let totalCooperativas = 1;
    let totalUsuarios = 0;
    let totalViajes = 0;
    let totalVentas = 0;
    let capacidadPromedio = 0;

    if (!ruc) {
      const [coopsRow] = await deps.db
        .select({ total: count() })
        .from(schema.cooperativas)
        .where(eq(schema.cooperativas.activo, true));
      const [usersRow] = await deps.db
        .select({ total: count() })
        .from(schema.user)
        .where(and(eq(schema.user.role, 'USUARIO'), eq(schema.user.banned, false)));
      const [ventasRow] = await deps.db
        .select({
          totalVentas: sql<number>`coalesce(sum(${schema.boletos.monto}), 0)`,
          totalViajes: sql<number>`count(distinct ${schema.boletos.horarioId})`,
        })
        .from(schema.boletos)
        .where(ne(schema.boletos.estado, 'CANCELADO'));
      const [capRow] = await deps.db
        .select({ avgCap: sql<number>`coalesce(round(avg(${schema.unidades.capacidad})), 0)` })
        .from(schema.unidades)
        .where(eq(schema.unidades.activo, true));

      totalCooperativas = Number(coopsRow?.total ?? 0);
      totalUsuarios = Number(usersRow?.total ?? 0);
      totalViajes = Number(ventasRow?.totalViajes ?? 0);
      totalVentas = Number(ventasRow?.totalVentas ?? 0);
      capacidadPromedio = Number(capRow?.avgCap ?? 0);
    } else {
      const [ventasRow] = await deps.db
        .select({
          totalVentas: sql<number>`coalesce(sum(${schema.boletos.monto}), 0)`,
          totalViajes: sql<number>`count(distinct ${schema.boletos.horarioId})`,
        })
        .from(schema.boletos)
        .innerJoin(schema.horarios, eq(schema.boletos.horarioId, schema.horarios.id))
        .innerJoin(schema.rutasFinales, eq(schema.horarios.rutaFinalId, schema.rutasFinales.id))
        .where(and(eq(schema.rutasFinales.cooperativaRuc, ruc), ne(schema.boletos.estado, 'CANCELADO')));

      const [capRow] = await deps.db
        .select({ avgCap: sql<number>`coalesce(round(avg(${schema.unidades.capacidad})), 0)` })
        .from(schema.unidades)
        .where(and(eq(schema.unidades.cooperativaRuc, ruc), eq(schema.unidades.activo, true)));

      totalViajes = Number(ventasRow?.totalViajes ?? 0);
      totalVentas = Number(ventasRow?.totalVentas ?? 0);
      capacidadPromedio = Number(capRow?.avgCap ?? 0);
    }

    const recentBoletosQuery = deps.db
      .select({
        fechaCompra: schema.boletos.fechaCompra,
        monto: schema.boletos.monto,
        cantidadAsientos: schema.boletos.cantidadAsientos,
      })
      .from(schema.boletos)
      .innerJoin(schema.horarios, eq(schema.boletos.horarioId, schema.horarios.id))
      .innerJoin(schema.rutasFinales, eq(schema.horarios.rutaFinalId, schema.rutasFinales.id))
      .where(
        ruc
          ? and(
              eq(schema.rutasFinales.cooperativaRuc, ruc),
              ne(schema.boletos.estado, 'CANCELADO'),
              gte(schema.boletos.fechaCompra, sinceTs)
            )
          : and(ne(schema.boletos.estado, 'CANCELADO'), gte(schema.boletos.fechaCompra, sinceTs))
      );

    const recentBoletos = await recentBoletosQuery;

    const dailyMap = new Map<string, { ingresos: number; boletos: number }>();
    for (let i = 0; i < 7; i++) {
      dailyMap.set(shiftIsoDay(curStart, i), { ingresos: 0, boletos: 0 });
    }

    let ventasSemanaActual = 0;
    let ventasSemanaAnterior = 0;
    let boletosSemanaActual = 0;
    let boletosSemanaAnterior = 0;

    for (const b of recentBoletos) {
      const day = toEcuadorIsoDay(new Date(b.fechaCompra));
      const monto = Number(b.monto ?? 0);
      if (day >= curStart && day <= hoy) {
        ventasSemanaActual += monto;
        boletosSemanaActual += 1;
        const entry = dailyMap.get(day);
        if (entry) {
          entry.ingresos += monto;
          entry.boletos += 1;
        }
      } else if (day >= prevStart && day < curStart) {
        ventasSemanaAnterior += monto;
        boletosSemanaAnterior += 1;
      }
    }

    const variacionSemanalPct =
      ventasSemanaAnterior > 0
        ? Math.round(((ventasSemanaActual - ventasSemanaAnterior) / ventasSemanaAnterior) * 100)
        : null;

    const ventasPorDia = Array.from(dailyMap.entries()).map(([fecha, val]) => ({
      fecha,
      ingresos: Number(val.ingresos.toFixed(2)),
      boletos: val.boletos,
    }));

    const coopScheduleFilter = ruc ? sql`AND rf.cooperativa_ruc = ${ruc}` : sql``;
    const upcomingRes = await deps.db.execute(sql`
      SELECT
        h.id AS "idHorario",
        h.fecha,
        h.hora_salida AS "horaSalida",
        coop.nombre AS "cooperativaNombre",
        co.nombre || ' -> ' || cd.nombre AS ruta,
        u.numero AS "busNumero",
        u.placa,
        u.capacidad,
        COUNT(CASE WHEN a.estado IN ('OCUPADO', 'ABORDADO') THEN 1 END)::int AS ocupados
      FROM horarios h
      JOIN rutas_finales rf ON rf.id = h.ruta_final_id
      JOIN cooperativas coop ON coop.ruc = rf.cooperativa_ruc
      JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
      JOIN ciudades co ON co.id = rg.origen_id
      JOIN ciudades cd ON cd.id = rg.destino_id
      JOIN unidades u ON u.id = h.unidad_id
      LEFT JOIN asientos_horario a ON a.horario_id = h.id
      WHERE h.activo = true
        AND h.fecha >= ${hoy}
        ${coopScheduleFilter}
      GROUP BY h.id, coop.nombre, co.nombre, cd.nombre, u.numero, u.placa, u.capacidad
      ORDER BY h.fecha ASC, h.hora_salida ASC
      LIMIT 30
    `);

    const upcomingRows = extractRows<Record<string, unknown>>(upcomingRes);
    let totalCapUpcoming = 0;
    let totalOccUpcoming = 0;
    const routeAgg = new Map<string, { ocupados: number; capacidad: number }>();

    const proximasSalidas = upcomingRows.map((row) => {
      const cap = Math.max(1, Number(row.capacidad));
      const occ = Number(row.ocupados ?? 0);
      const ruta = String(row.ruta);
      totalCapUpcoming += cap;
      totalOccUpcoming += occ;
      const curRoute = routeAgg.get(ruta) ?? { ocupados: 0, capacidad: 0 };
      curRoute.ocupados += occ;
      curRoute.capacidad += cap;
      routeAgg.set(ruta, curRoute);
      return {
        idHorario: Number(row.idHorario),
        fecha: String(row.fecha),
        horaSalida: String(row.horaSalida),
        ruta,
        cooperativaNombre: String(row.cooperativaNombre),
        busNumero: Number(row.busNumero),
        placa: String(row.placa),
        ocupados: occ,
        capacidad: cap,
        ocupacionPct: Math.min(100, Math.round((occ / cap) * 100)),
      };
    });

    const ocupacionPromedioPct =
      totalCapUpcoming > 0 ? Math.min(100, Math.round((totalOccUpcoming / totalCapUpcoming) * 100)) : 0;

    const ocupacionPorRuta = Array.from(routeAgg.entries())
      .map(([ruta, agg]) => ({
        ruta,
        ocupados: agg.ocupados,
        capacidad: agg.capacidad,
        ocupacionPct: agg.capacidad > 0 ? Math.min(100, Math.round((agg.ocupados / agg.capacidad) * 100)) : 0,
      }))
      .sort((a, b) => b.ocupacionPct - a.ocupacionPct)
      .slice(0, 6);

    return c.json({
      totalCooperativas,
      totalUsuarios,
      totalViajes,
      totalVentas: Number(totalVentas.toFixed(2)),
      capacidadPromedio,
      ventasSemanaActual: Number(ventasSemanaActual.toFixed(2)),
      ventasSemanaAnterior: Number(ventasSemanaAnterior.toFixed(2)),
      variacionSemanalPct,
      boletosSemanaActual,
      boletosSemanaAnterior,
      ocupacionPromedioPct,
      ventasPorDia,
      ocupacionPorRuta,
      proximasSalidas: proximasSalidas.slice(0, 6),
    });
  });

  // Listar cooperativas (ADMIN ve todas paginadas, COOPERATIVA solo la suya)
  app.get('/cooperativas', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const u = c.get('currentUser');
    if (u.role === 'COOPERATIVA' && u.cooperativaRuc) {
      const coop = await deps.db.query.cooperativas.findFirst({
        where: and(eq(schema.cooperativas.ruc, u.cooperativaRuc), eq(schema.cooperativas.activo, true)),
      });
      return c.json({ content: coop ? [coop] : [], totalElements: coop ? 1 : 0 });
    }

    const page = Math.max(0, Number(c.req.query('page') || 0));
    const size = Math.min(100, Math.max(1, Number(c.req.query('size') || 20)));
    const q = c.req.query('q')?.trim();

    const where = q
      ? and(
          eq(schema.cooperativas.activo, true),
          or(ilike(schema.cooperativas.nombre, `%${q}%`), ilike(schema.cooperativas.ruc, `%${q}%`))
        )
      : eq(schema.cooperativas.activo, true);

    const rows = await deps.db
      .select()
      .from(schema.cooperativas)
      .where(where)
      .limit(size)
      .offset(page * size);

    const [totalRow] = await deps.db.select({ total: count() }).from(schema.cooperativas).where(where);
    return c.json({ content: rows, totalElements: Number(totalRow?.total ?? rows.length), page, size });
  });

  app.get('/cooperativas/:ruc', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const coop = await deps.db.query.cooperativas.findFirst({
      where: and(eq(schema.cooperativas.ruc, ruc), eq(schema.cooperativas.activo, true)),
    });
    if (!coop) return c.json({ message: 'Cooperativa no encontrada' }, 404);
    return c.json(coop);
  });

  app.post('/cooperativas', authMw, requireRoles('ADMIN'), async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = CooperativaCreateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ message: parsed.error.issues[0]?.message || 'Datos inválidos' }, 400);
    }

    const d = parsed.data;
    const existsCoop = await deps.db.query.cooperativas.findFirst({
      where: eq(schema.cooperativas.ruc, d.ruc),
    });
    if (existsCoop) return c.json({ message: 'Ya existe una cooperativa con ese RUC' }, 409);

    const existsUser = await deps.db.query.user.findFirst({
      where: eq(schema.user.username, d.ruc),
    });
    if (existsUser) return c.json({ message: 'Ya existe un usuario con ese RUC' }, 409);

    const [createdCoop] = await deps.db
      .insert(schema.cooperativas)
      .values({
        ruc: d.ruc,
        nombre: d.nombre,
        direccion: d.direccion,
        correo: d.correo ?? null,
        telefono: d.telefono ?? null,
        estado: 'PENDIENTE',
        activo: true,
      })
      .returning();

    const syntheticEmail = d.correo ? d.correo.toLowerCase() : `${d.ruc}@cooperativa.gobuss.ec`;
    const signUp = await deps.auth.api.signUpEmail({
      body: {
        email: syntheticEmail,
        password: d.clave,
        name: d.nombre,
        username: d.ruc,
      },
    });

    if (signUp?.user?.id) {
      await deps.db
        .update(schema.user)
        .set({ role: 'COOPERATIVA', cooperativaRuc: d.ruc })
        .where(eq(schema.user.id, signUp.user.id));
    }

    await deps.edgeCache?.invalidatePaths(['/api/cooperativas/publicas']);
    return c.json(createdCoop, 201);
  });

  app.put('/cooperativas/:ruc', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const raw = await c.req.json().catch(() => null);
    const parsed = CooperativaUpdateSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ message: parsed.error.issues[0]?.message || 'Datos inválidos' }, 400);
    }

    const [updated] = await deps.db
      .update(schema.cooperativas)
      .set({
        ...(parsed.data.nombre !== undefined ? { nombre: parsed.data.nombre } : {}),
        ...(parsed.data.direccion !== undefined ? { direccion: parsed.data.direccion } : {}),
        ...(parsed.data.correo !== undefined ? { correo: parsed.data.correo } : {}),
        ...(parsed.data.telefono !== undefined ? { telefono: parsed.data.telefono } : {}),
      })
      .where(eq(schema.cooperativas.ruc, ruc))
      .returning();

    if (!updated) return c.json({ message: 'Cooperativa no encontrada' }, 404);
    await deps.edgeCache?.invalidatePaths(['/api/cooperativas/publicas']);
    return c.json(updated);
  });

  app.patch('/cooperativas/:ruc/aprobar', authMw, requireRoles('ADMIN'), async (c) => {
    const ruc = c.req.param('ruc');
    const [updated] = await deps.db
      .update(schema.cooperativas)
      .set({ estado: 'APROBADA' })
      .where(eq(schema.cooperativas.ruc, ruc))
      .returning();
    if (!updated) return c.json({ message: 'Cooperativa no encontrada' }, 404);
    await deps.edgeCache?.invalidatePaths(['/api/cooperativas/publicas']);
    return c.json(updated);
  });

  app.patch('/cooperativas/:ruc/rechazar', authMw, requireRoles('ADMIN'), async (c) => {
    const ruc = c.req.param('ruc');
    const [updated] = await deps.db
      .update(schema.cooperativas)
      .set({ estado: 'RECHAZADA' })
      .where(eq(schema.cooperativas.ruc, ruc))
      .returning();
    if (!updated) return c.json({ message: 'Cooperativa no encontrada' }, 404);
    await deps.edgeCache?.invalidatePaths(['/api/cooperativas/publicas']);
    return c.json(updated);
  });

  app.delete('/cooperativas/:ruc', authMw, requireRoles('ADMIN'), async (c) => {
    const ruc = c.req.param('ruc');
    const [updated] = await deps.db
      .update(schema.cooperativas)
      .set({ activo: false })
      .where(eq(schema.cooperativas.ruc, ruc))
      .returning();
    if (!updated) return c.json({ message: 'Cooperativa no encontrada' }, 404);

    await deps.db
      .update(schema.user)
      .set({ banned: true, banReason: 'Cooperativa desactivada' })
      .where(eq(schema.user.cooperativaRuc, ruc));

    await deps.edgeCache?.invalidatePaths(['/api/cooperativas/publicas']);
    return c.body(null, 204);
  });

  // Correos autorizados específicos por cooperativa
  app.get('/cooperativas/:ruc/correos-autorizados', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const rows = await deps.db
      .select({
        id: schema.cooperativaAccesosCorreo.id,
        cooperativaRuc: schema.cooperativaAccesosCorreo.cooperativaRuc,
        email: schema.cooperativaAccesosCorreo.email,
        activo: schema.cooperativaAccesosCorreo.activo,
        createdAt: schema.cooperativaAccesosCorreo.createdAt,
      })
      .from(schema.cooperativaAccesosCorreo)
      .where(
        and(
          eq(schema.cooperativaAccesosCorreo.cooperativaRuc, ruc),
          eq(schema.cooperativaAccesosCorreo.activo, true)
        )
      )
      .orderBy(schema.cooperativaAccesosCorreo.email);

    return c.json(rows);
  });

  app.post('/cooperativas/:ruc/correos-autorizados', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const parsed = z
      .object({ email: z.string().trim().email('Ingresa un correo electrónico válido') })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ message: parsed.error.issues[0]?.message || 'Correo inválido' }, 400);
    }

    const email = parsed.data.email.toLowerCase();
    const [row] = await deps.db
      .insert(schema.cooperativaAccesosCorreo)
      .values({ cooperativaRuc: ruc, email, activo: true })
      .onConflictDoUpdate({
        target: [schema.cooperativaAccesosCorreo.cooperativaRuc, schema.cooperativaAccesosCorreo.email],
        set: { activo: true },
      })
      .returning();

    return c.json(row, 201);
  });

  app.delete('/cooperativas/:ruc/correos-autorizados/:id', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const id = Number(c.req.param('id'));
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const [deleted] = await deps.db
      .delete(schema.cooperativaAccesosCorreo)
      .where(
        and(
          eq(schema.cooperativaAccesosCorreo.id, id),
          eq(schema.cooperativaAccesosCorreo.cooperativaRuc, ruc)
        )
      )
      .returning();

    if (!deleted) return c.json({ message: 'Correo autorizado no encontrado' }, 404);
    return c.body(null, 204);
  });

  // Persistencia y auditoría de correos (email_outbox)
  app.get('/admin/correos', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const u = c.get('currentUser');
    const rucFilter = u.role === 'COOPERATIVA' && u.cooperativaRuc ? u.cooperativaRuc : null;

    const rows = await deps.db
      .select({
        id: schema.emailOutbox.id,
        boletoId: schema.emailOutbox.boletoId,
        cooperativaRuc: schema.emailOutbox.cooperativaRuc,
        recipientEmail: schema.emailOutbox.recipientEmail,
        recipientName: schema.emailOutbox.recipientName,
        subject: schema.emailOutbox.subject,
        status: schema.emailOutbox.status,
        attempts: schema.emailOutbox.attempts,
        maxAttempts: schema.emailOutbox.maxAttempts,
        lastError: schema.emailOutbox.lastError,
        nextRetryAt: schema.emailOutbox.nextRetryAt,
        sentAt: schema.emailOutbox.sentAt,
        createdAt: schema.emailOutbox.createdAt,
      })
      .from(schema.emailOutbox)
      .where(rucFilter ? eq(schema.emailOutbox.cooperativaRuc, rucFilter) : undefined)
      .orderBy(desc(schema.emailOutbox.createdAt))
      .limit(50);

    return c.json(rows);
  });

  app.post('/admin/correos/:id/reintentar', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const u = c.get('currentUser');
    const id = Number(c.req.param('id'));
    const row = await deps.db.query.emailOutbox.findFirst({
      where: eq(schema.emailOutbox.id, id),
    });
    if (!row) return c.json({ message: 'Registro de correo no encontrado' }, 404);
    if (u.role === 'COOPERATIVA' && row.cooperativaRuc !== u.cooperativaRuc) {
      return c.json({ message: 'No tienes permiso sobre este registro de correo' }, 403);
    }
    if (!deps.emailQueue.retryById) {
      return c.json({ message: 'Reintento no disponible en este entorno' }, 501);
    }
    const outcome = await deps.emailQueue.retryById(id);
    if (!outcome) return c.json({ message: 'Registro no encontrado' }, 404);
    return c.json(outcome);
  });

  return app;
}
