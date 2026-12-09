import { Hono } from 'hono';
import { and, eq, gte, lte, ne, sql } from 'drizzle-orm';
import { extractRows, schema } from '../db/pg';
import {
  AyudanteCreateSchema,
  AyudanteUpdateSchema,
  ConductorCreateSchema,
  ConductorUpdateSchema,
  UnidadCreateSchema,
  UnidadUpdateSchema,
} from '@gobuss/shared';
import {
  createAuthMiddleware,
  ensureCoopAccess,
  requireRoles,
  type AppDeps,
  type AppEnv,
} from '../middleware/auth-guard';
import { createFieldCrypto } from '../services/field-crypto';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDateRange(
  inicioRaw: string | undefined,
  finRaw: string | undefined
): { ok: true; inicio: string; fin: string } | { ok: false; message: string } {
  const inicio = inicioRaw?.trim() || '2020-01-01';
  const fin = finRaw?.trim() || '2099-12-31';
  if (!ISO_DATE_RE.test(inicio) || !ISO_DATE_RE.test(fin)) {
    return { ok: false, message: 'Formato de fecha inválido. Usa YYYY-MM-DD.' };
  }
  if (inicio > fin) {
    return { ok: false, message: 'La fecha de inicio no puede ser mayor que la fecha fin.' };
  }
  return { ok: true, inicio, fin };
}

export function buildOperacionRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const fieldCrypto = createFieldCrypto(deps.config.dataEncryptionKey);
  const revealCelular = async <T extends { celular: string | null }>(row: T): Promise<T> => ({
    ...row,
    celular: await fieldCrypto.decrypt(row.celular),
  });
  const authMw = createAuthMiddleware(deps);

  // ==========================================
  // UNIDADES
  // ==========================================
  app.get('/cooperativas/:ruc/unidades', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const list = await deps.db
      .select()
      .from(schema.unidades)
      .where(and(eq(schema.unidades.cooperativaRuc, ruc), eq(schema.unidades.activo, true)));
    return c.json(list);
  });

  app.post('/cooperativas/:ruc/unidades', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const parsed = UnidadCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ message: parsed.error.issues[0]?.message || 'Datos inválidos' }, 400);

    const existing = await deps.db.query.unidades.findFirst({
      where: and(eq(schema.unidades.cooperativaRuc, ruc), eq(schema.unidades.numero, parsed.data.numero)),
    });
    if (existing) return c.json({ message: `Ya existe la unidad #${parsed.data.numero}` }, 409);

    const [created] = await deps.db
      .insert(schema.unidades)
      .values({
        cooperativaRuc: ruc,
        numero: parsed.data.numero,
        placa: parsed.data.placa,
        marca: parsed.data.marca ?? null,
        modelo: parsed.data.modelo ?? null,
        capacidad: parsed.data.capacidad,
      })
      .returning();
    return c.json(created, 201);
  });

  app.put('/cooperativas/:ruc/unidades/:id', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const id = Number(c.req.param('id'));
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const parsed = UnidadUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ message: 'Datos inválidos' }, 400);

    const [updated] = await deps.db
      .update(schema.unidades)
      .set(parsed.data)
      .where(and(eq(schema.unidades.id, id), eq(schema.unidades.cooperativaRuc, ruc)))
      .returning();
    if (!updated) return c.json({ message: 'Unidad no encontrada en esta cooperativa' }, 404);
    return c.json(updated);
  });

  app.delete('/cooperativas/:ruc/unidades/:id', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const id = Number(c.req.param('id'));
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const [deleted] = await deps.db
      .update(schema.unidades)
      .set({ activo: false })
      .where(and(eq(schema.unidades.id, id), eq(schema.unidades.cooperativaRuc, ruc)))
      .returning();
    if (!deleted) return c.json({ message: 'Unidad no encontrada en esta cooperativa' }, 404);
    return c.body(null, 204);
  });

  // ==========================================
  // CONDUCTORES + CLAVE TEMPORAL 24H
  // ==========================================
  app.get('/cooperativas/:ruc/conductores', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const list = await deps.db
      .select()
      .from(schema.conductores)
      .where(and(eq(schema.conductores.cooperativaRuc, ruc), eq(schema.conductores.activo, true)));
    return c.json(await Promise.all(list.map(revealCelular)));
  });

  app.post('/cooperativas/:ruc/conductores', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const parsed = ConductorCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ message: parsed.error.issues[0]?.message || 'Datos inválidos' }, 400);
    const d = parsed.data;

    const existsUser = await deps.db.query.user.findFirst({ where: eq(schema.user.username, d.cedula) });
    if (existsUser) return c.json({ message: 'Ya existe una cuenta registrada con esa cédula' }, 409);

    if (d.rutaAsignadaId) {
      const ruta = await deps.db.query.rutasFinales.findFirst({
        where: and(eq(schema.rutasFinales.id, d.rutaAsignadaId), eq(schema.rutasFinales.cooperativaRuc, ruc)),
      });
      if (!ruta) return c.json({ message: 'Ruta no pertenece a esta cooperativa' }, 404);
    }
    if (d.unidadAsignadaId) {
      const unidad = await deps.db.query.unidades.findFirst({
        where: and(eq(schema.unidades.id, d.unidadAsignadaId), eq(schema.unidades.cooperativaRuc, ruc)),
      });
      if (!unidad) return c.json({ message: 'Unidad no pertenece a esta cooperativa' }, 404);
    }

    const claveTemporal = `GB-${crypto.randomUUID().slice(0, 12)}`;
    const temporaryUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const signUp = await deps.auth.api.signUpEmail({
      body: {
        email: `${d.cedula}@conductor.gobuss.ec`,
        password: claveTemporal,
        name: d.nombre,
        username: d.cedula,
      },
    });
    if (!signUp?.user?.id) {
      return c.json({ message: 'No se pudo crear la credencial del conductor' }, 500);
    }

    await deps.db
      .update(schema.user)
      .set({
        role: 'CONDUCTOR',
        cooperativaRuc: ruc,
        cedula: d.cedula,
        celular: await fieldCrypto.encrypt(d.celular),
        mustChangePassword: true,
        temporaryUntil,
      })
      .where(eq(schema.user.id, signUp.user.id));

    const [created] = await deps.db
      .insert(schema.conductores)
      .values({
        cedula: d.cedula,
        userId: signUp.user.id,
        cooperativaRuc: ruc,
        nombre: d.nombre,
        celular: await fieldCrypto.encrypt(d.celular),
        rutaAsignadaId: d.rutaAsignadaId ?? null,
        unidadAsignadaId: d.unidadAsignadaId ?? null,
      })
      .returning();

    return c.json({ ...(await revealCelular(created)), claveTemporal }, 201);
  });

  app.post('/cooperativas/:ruc/conductores/:cedula/clave-temporal', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const cedula = c.req.param('cedula');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const conductor = await deps.db.query.conductores.findFirst({
      where: and(eq(schema.conductores.cedula, cedula), eq(schema.conductores.cooperativaRuc, ruc)),
    });
    if (!conductor || !conductor.userId) return c.json({ message: 'Conductor no encontrado' }, 404);

    const claveTemporal = `GB-${crypto.randomUUID().slice(0, 12)}`;
    const temporaryUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const ctx = await deps.auth.$context;
    const hashed = await ctx.password.hash(claveTemporal);

    await deps.db
      .update(schema.account)
      .set({ password: hashed, updatedAt: new Date() })
      .where(eq(schema.account.userId, conductor.userId));

    // Revocar todas las sesiones activas y marcar cambio obligatorio
    await deps.db.delete(schema.session).where(eq(schema.session.userId, conductor.userId));
    await deps.db
      .update(schema.user)
      .set({ mustChangePassword: true, temporaryUntil, updatedAt: new Date() })
      .where(eq(schema.user.id, conductor.userId));

    return c.json({ claveTemporal, temporaryUntil });
  });

  app.put('/cooperativas/:ruc/conductores/:cedula', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const cedula = c.req.param('cedula');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const parsed = ConductorUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ message: 'Datos inválidos' }, 400);

    const [updated] = await deps.db
      .update(schema.conductores)
      .set(
        parsed.data.celular === undefined
          ? parsed.data
          : { ...parsed.data, celular: await fieldCrypto.encrypt(parsed.data.celular) }
      )
      .where(and(eq(schema.conductores.cedula, cedula), eq(schema.conductores.cooperativaRuc, ruc)))
      .returning();
    if (!updated) return c.json({ message: 'Conductor no encontrado' }, 404);
    return c.json(await revealCelular(updated));
  });

  app.delete('/cooperativas/:ruc/conductores/:cedula', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const cedula = c.req.param('cedula');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const [deleted] = await deps.db
      .update(schema.conductores)
      .set({ activo: false })
      .where(and(eq(schema.conductores.cedula, cedula), eq(schema.conductores.cooperativaRuc, ruc)))
      .returning();
    if (!deleted) return c.json({ message: 'Conductor no encontrado' }, 404);
    if (deleted.userId) {
      await deps.db.update(schema.user).set({ banned: true }).where(eq(schema.user.id, deleted.userId));
      await deps.db.delete(schema.session).where(eq(schema.session.userId, deleted.userId));
    }
    return c.body(null, 204);
  });

  // ==========================================
  // AYUDANTES
  // ==========================================
  app.get('/cooperativas/:ruc/ayudantes', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const list = await deps.db
      .select()
      .from(schema.ayudantes)
      .where(and(eq(schema.ayudantes.cooperativaRuc, ruc), eq(schema.ayudantes.activo, true)));
    return c.json(await Promise.all(list.map(revealCelular)));
  });

  app.post('/cooperativas/:ruc/ayudantes', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const parsed = AyudanteCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ message: parsed.error.issues[0]?.message || 'Datos inválidos' }, 400);
    const d = parsed.data;

    if (d.conductorCedula) {
      const cond = await deps.db.query.conductores.findFirst({
        where: and(eq(schema.conductores.cedula, d.conductorCedula), eq(schema.conductores.cooperativaRuc, ruc)),
      });
      if (!cond) return c.json({ message: 'Conductor no pertenece a esta cooperativa' }, 404);
    }

    const [created] = await deps.db
      .insert(schema.ayudantes)
      .values({
        cedula: d.cedula,
        cooperativaRuc: ruc,
        nombres: d.nombres,
        celular: await fieldCrypto.encrypt(d.celular),
        conductorCedula: d.conductorCedula ?? null,
      })
      .returning();
    return c.json(await revealCelular(created), 201);
  });

  app.put('/cooperativas/:ruc/ayudantes/:cedula', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const cedula = c.req.param('cedula');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const parsed = AyudanteUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ message: 'Datos inválidos' }, 400);

    const [updated] = await deps.db
      .update(schema.ayudantes)
      .set(
        parsed.data.celular === undefined
          ? parsed.data
          : { ...parsed.data, celular: await fieldCrypto.encrypt(parsed.data.celular) }
      )
      .where(and(eq(schema.ayudantes.cedula, cedula), eq(schema.ayudantes.cooperativaRuc, ruc)))
      .returning();
    if (!updated) return c.json({ message: 'Ayudante no encontrado' }, 404);
    return c.json(await revealCelular(updated));
  });

  app.delete('/cooperativas/:ruc/ayudantes/:cedula', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const cedula = c.req.param('cedula');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const [deleted] = await deps.db
      .update(schema.ayudantes)
      .set({ activo: false })
      .where(and(eq(schema.ayudantes.cedula, cedula), eq(schema.ayudantes.cooperativaRuc, ruc)))
      .returning();
    if (!deleted) return c.json({ message: 'Ayudante no encontrado' }, 404);
    return c.body(null, 204);
  });

  // ==========================================
  // REPORTES (INCLUYE PDF TYPST EN MEMORIA)
  // ==========================================
  app.get('/cooperativas/:ruc/reportes/ventas-ruta', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const rows = await queryVentasPorRuta(deps, ruc);
    return c.json(rows);
  });

  app.get('/cooperativas/:ruc/reportes/ventas-fecha', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const range = parseDateRange(c.req.query('inicio'), c.req.query('fin'));
    if (!range.ok) return c.json({ message: range.message }, 400);
    const { inicio, fin } = range;

    const rows = await deps.db
      .select({
        fecha: schema.boletos.fechaViaje,
        boletos: sql<number>`count(${schema.boletos.id})`,
        ingresos: sql<number>`coalesce(sum(${schema.boletos.monto}), 0)`,
      })
      .from(schema.boletos)
      .innerJoin(schema.horarios, eq(schema.boletos.horarioId, schema.horarios.id))
      .innerJoin(schema.rutasFinales, eq(schema.horarios.rutaFinalId, schema.rutasFinales.id))
      .where(
        and(
          eq(schema.rutasFinales.cooperativaRuc, ruc),
          ne(schema.boletos.estado, 'CANCELADO'),
          gte(schema.boletos.fechaViaje, inicio),
          lte(schema.boletos.fechaViaje, fin)
        )
      )
      .groupBy(schema.boletos.fechaViaje)
      .orderBy(schema.boletos.fechaViaje);

    return c.json(rows.map((r) => ({ ...r, boletos: Number(r.boletos), ingresos: Number(r.ingresos) })));
  });

  app.get('/cooperativas/:ruc/reportes/ocupacion-horario', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const range = parseDateRange(c.req.query('inicio'), c.req.query('fin'));
    if (!range.ok) return c.json({ message: range.message }, 400);
    const { inicio, fin } = range;

    const rows = await deps.db.execute(sql`
      SELECT
        c_ori.nombre || ' - ' || c_dst.nombre AS ruta,
        h.fecha,
        h.hora_salida AS "horaSalida",
        u.placa,
        COUNT(CASE WHEN a.estado IN ('OCUPADO', 'ABORDADO') THEN 1 END)::int AS ocupados,
        u.capacidad
      FROM horarios h
      JOIN rutas_finales rf ON rf.id = h.ruta_final_id
      JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
      JOIN ciudades c_ori ON c_ori.id = rg.origen_id
      JOIN ciudades c_dst ON c_dst.id = rg.destino_id
      JOIN unidades u ON u.id = h.unidad_id
      LEFT JOIN asientos_horario a ON a.horario_id = h.id
      WHERE rf.cooperativa_ruc = ${ruc}
        AND h.fecha BETWEEN ${inicio} AND ${fin}
      GROUP BY h.id, c_ori.nombre, c_dst.nombre, h.fecha, h.hora_salida, u.placa, u.capacidad
      ORDER BY h.fecha, h.hora_salida
    `);

    return c.json(extractRows(rows));
  });

  app.get('/cooperativas/:ruc/reportes/ventas-ruta/pdf', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const coop = await deps.db.query.cooperativas.findFirst({ where: eq(schema.cooperativas.ruc, ruc) });
    if (!coop) return c.json({ message: 'Cooperativa no encontrada' }, 404);

    const rows = await queryVentasPorRuta(deps, ruc);
    const pdfBytes = await deps.pdf.generateSalesReportPdf(coop.nombre, ruc, rows);

    return new Response(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="reporte_ventas_${ruc}.pdf"`,
      },
    });
  });

  return app;
}

async function queryVentasPorRuta(deps: AppDeps, ruc: string) {
  const res = await deps.db.execute(sql`
    SELECT
      c_ori.nombre || ' - ' || c_dst.nombre AS ruta,
      COUNT(b.id)::int AS boletos,
      COALESCE(SUM(b.monto), 0)::float8 AS ingresos
    FROM boletos b
    JOIN horarios h ON h.id = b.horario_id
    JOIN rutas_finales rf ON rf.id = h.ruta_final_id
    JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
    JOIN ciudades c_ori ON c_ori.id = rg.origen_id
    JOIN ciudades c_dst ON c_dst.id = rg.destino_id
    WHERE rf.cooperativa_ruc = ${ruc}
      AND b.estado <> 'CANCELADO'
    GROUP BY c_ori.nombre, c_dst.nombre
    ORDER BY ingresos DESC
  `);
  const list = extractRows<{ ruta: string; boletos: number; ingresos: number }>(res);
  return list.map((r) => ({
    ruta: String(r.ruta),
    boletos: Number(r.boletos),
    ingresos: Number(r.ingresos),
  }));
}
