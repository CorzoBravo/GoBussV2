import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  CiudadCreateSchema,
  CiudadUpdateSchema,
  HorarioCreateSchema,
  RutaFinalCreateSchema,
  RutaFinalUpdateSchema,
  RutaGeneralCreateSchema,
} from '@gobuss/shared';
import { extractRows, schema } from '../db/pg';
import {
  createAuthMiddleware,
  createRateLimitMiddleware,
  ensureCoopAccess,
  requireRoles,
  type AppDeps,
  type AppEnv,
} from '../middleware/auth-guard';
import { geocodeCiudadEcuador } from '../services/external-data';
import { getNowInEcuador } from '../utils/datetime';

const ROUTE_DURATIONS_MIN: Record<string, number> = {
  'quito|guayaquil': 480,
  'quito|cuenca': 510,
  'quito|ambato': 150,
  'ambato|cuenca': 360,
  'ambato|guayaquil': 330,
  'cuenca|guayaquil': 240,
};

function estimateDurationMinutes(origen: string, destino: string): number {
  const pair = [origen.trim().toLowerCase(), destino.trim().toLowerCase()].sort().join('|');
  return ROUTE_DURATIONS_MIN[pair] ?? 300;
}

function computeArrival(horaSalida: string, duracionMinutos: number): { horaLlegada: string; llegaDiaSiguiente: boolean } {
  const [hhStr, mmStr] = horaSalida.split(':');
  const startMin = (Number(hhStr) || 0) * 60 + (Number(mmStr) || 0);
  const totalMin = startMin + duracionMinutos;
  const llegaDiaSiguiente = totalMin >= 24 * 60;
  const wrapped = ((totalMin % (24 * 60)) + 24 * 60) % (24 * 60);
  const hh = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const mm = String(wrapped % 60).padStart(2, '0');
  return { horaLlegada: `${hh}:${mm}`, llegaDiaSiguiente };
}

function deriveServiceType(capacidad: number): 'VIP Cama' | 'Semi-Cama' | 'Ejecutivo' {
  if (capacidad <= 34) return 'VIP Cama';
  if (capacidad <= 38) return 'Semi-Cama';
  return 'Ejecutivo';
}

async function resolveOptionalUserId(deps: AppDeps, headers: Headers): Promise<string | null> {
  const session = await deps.auth.api.getSession({ headers }).catch(() => null);
  return session?.user?.id ?? null;
}

export function buildRutasHorariosRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const authMw = createAuthMiddleware(deps);
  const sseLimiter = createRateLimitMiddleware(deps.locks, 'seats-stream', 30, 60);
  const tileLimiter = createRateLimitMiddleware(deps.locks, 'map-tiles', 180, 60);

  // ==========================================
  // CIUDADES & RUTAS (Público lectura / Admin escritura)
  // ==========================================
  app.get('/rutas/ciudades', async (c) => {
    const cached = await deps.edgeCache?.match(c.req.raw);
    if (cached) return cached;

    const list = await deps.db
      .select()
      .from(schema.ciudades)
      .where(eq(schema.ciudades.activo, true))
      .orderBy(schema.ciudades.nombre);
    const res = c.json(list);
    await deps.edgeCache?.put(c.req.raw, res, 300);
    return res;
  });

  app.get('/rutas/ciudades/geocodificar', authMw, requireRoles('ADMIN'), async (c) => {
    const q = c.req.query('q')?.trim() || '';
    if (q.length < 2) {
      return c.json({ message: 'Ingresa al menos 2 caracteres para buscar' }, 400);
    }
    const resolved = await geocodeCiudadEcuador(deps.fetchExternal ?? fetch, q);
    if (!resolved) {
      return c.json(
        { message: 'No encontramos esa ciudad en Ecuador. Haz clic directamente en el mapa.' },
        404
      );
    }
    return c.json({ latitud: resolved.latitud, longitud: resolved.longitud });
  });

  app.get('/rutas/mapa/tiles/:z/:x/:y', authMw, requireRoles('ADMIN'), tileLimiter, async (c) => {
    const z = Number(c.req.param('z'));
    const x = Number(c.req.param('x'));
    const y = Number(c.req.param('y').replace(/\.png$/i, ''));
    const maxCoord = 2 ** z - 1;

    if (
      !Number.isInteger(z) ||
      z < 4 ||
      z > 18 ||
      !Number.isInteger(x) ||
      x < 0 ||
      x > maxCoord ||
      !Number.isInteger(y) ||
      y < 0 ||
      y > maxCoord
    ) {
      return c.json({ message: 'Coordenadas de mapa inválidas' }, 400);
    }

    const cached = await deps.edgeCache?.match(c.req.raw);
    if (cached) return cached;

    const fetcher = deps.fetchExternal ?? fetch;
    const sources: Array<{ url: string; headers?: Record<string, string> }> = [
      {
        url: `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
        headers: { 'User-Agent': 'GoBussV2/2.0 (https://gobussec.com)' },
      },
      {
        url: `https://a.basemaps.cartocdn.com/rastertiles/voyager/${z}/${x}/${y}.png`,
      },
    ];

    for (const src of sources) {
      try {
        const upstream = await fetcher(src.url, {
          headers: src.headers,
          signal: AbortSignal.timeout(4000),
        });
        if (upstream.ok) {
          const buf = await upstream.arrayBuffer();
          const res = new Response(buf, {
            status: 200,
            headers: {
              'Content-Type': 'image/png',
              'Cache-Control': 'public, max-age=86400',
            },
          });
          await deps.edgeCache?.put(c.req.raw, res, 86400);
          return res;
        }
      } catch {
        // Probar siguiente proveedor de tiles
      }
    }

    return c.json({ message: 'No se pudieron cargar las teselas del mapa' }, 502);
  });

  app.post('/rutas/ciudades', authMw, requireRoles('ADMIN'), async (c) => {
    const parsed = CiudadCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ message: parsed.error.issues[0]?.message || 'Datos inválidos' }, 400);

    const existing = await deps.db.execute(
      sql`SELECT id FROM ciudades WHERE lower(nombre) = lower(${parsed.data.nombre}) LIMIT 1`
    );
    const rows = extractRows<{ id: number }>(existing);
    if (rows.length > 0) return c.json({ message: 'La ciudad ya existe' }, 409);

    let latitud = parsed.data.latitud ?? null;
    let longitud = parsed.data.longitud ?? null;
    if (latitud === null || longitud === null) {
      const resolved = await geocodeCiudadEcuador(deps.fetchExternal ?? fetch, parsed.data.nombre);
      if (resolved) {
        latitud = resolved.latitud;
        longitud = resolved.longitud;
      }
    }

    const [created] = await deps.db
      .insert(schema.ciudades)
      .values({
        nombre: parsed.data.nombre,
        latitud,
        longitud,
      })
      .returning();
    await deps.edgeCache?.invalidatePaths(['/api/rutas/ciudades', '/api/rutas/generales']);
    return c.json(created, 201);
  });

  app.put('/rutas/ciudades/:id', authMw, requireRoles('ADMIN'), async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ message: 'ID de ciudad inválido' }, 400);
    }

    const parsed = CiudadUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ message: parsed.error.issues[0]?.message || 'Datos inválidos' }, 400);
    }

    const existing = await deps.db.query.ciudades.findFirst({
      where: eq(schema.ciudades.id, id),
    });
    if (!existing) return c.json({ message: 'Ciudad no encontrada' }, 404);

    if (parsed.data.nombre) {
      const dup = await deps.db.execute(
        sql`SELECT id FROM ciudades WHERE id <> ${id} AND lower(nombre) = lower(${parsed.data.nombre}) LIMIT 1`
      );
      if (extractRows(dup).length > 0) {
        return c.json({ message: 'Ya existe otra ciudad con ese nombre' }, 409);
      }
    }

    const nextNombre = parsed.data.nombre ?? existing.nombre;
    let nextLat = parsed.data.latitud !== undefined ? parsed.data.latitud : existing.latitud;
    let nextLng = parsed.data.longitud !== undefined ? parsed.data.longitud : existing.longitud;

    if (
      parsed.data.nombre &&
      parsed.data.latitud === undefined &&
      parsed.data.longitud === undefined &&
      (nextLat === null || nextLng === null)
    ) {
      const resolved = await geocodeCiudadEcuador(deps.fetchExternal ?? fetch, nextNombre);
      if (resolved) {
        nextLat = resolved.latitud;
        nextLng = resolved.longitud;
      }
    }

    const [updated] = await deps.db
      .update(schema.ciudades)
      .set({
        nombre: nextNombre,
        latitud: nextLat,
        longitud: nextLng,
      })
      .where(eq(schema.ciudades.id, id))
      .returning();

    await deps.edgeCache?.invalidatePaths(['/api/rutas/ciudades', '/api/rutas/generales']);
    return c.json(updated);
  });

  app.delete('/rutas/ciudades/:id', authMw, requireRoles('ADMIN'), async (c) => {
    const id = Number(c.req.param('id'));
    const [deleted] = await deps.db
      .update(schema.ciudades)
      .set({ activo: false })
      .where(eq(schema.ciudades.id, id))
      .returning();
    if (!deleted) return c.json({ message: 'Ciudad no encontrada' }, 404);
    await deps.edgeCache?.invalidatePaths(['/api/rutas/ciudades', '/api/rutas/generales']);
    return c.body(null, 204);
  });

  app.get('/rutas/generales', async (c) => {
    const cached = await deps.edgeCache?.match(c.req.raw);
    if (cached) return cached;

    const res = await deps.db.execute(sql`
      SELECT
        rg.id,
        json_build_object('id', co.id, 'nombre', co.nombre) AS origen,
        json_build_object('id', cd.id, 'nombre', cd.nombre) AS destino
      FROM rutas_generales rg
      JOIN ciudades co ON co.id = rg.origen_id
      JOIN ciudades cd ON cd.id = rg.destino_id
      WHERE rg.activo = true
      ORDER BY co.nombre, cd.nombre
    `);
    const jsonRes = c.json(extractRows(res));
    await deps.edgeCache?.put(c.req.raw, jsonRes, 300);
    return jsonRes;
  });

  app.post('/rutas/generales', authMw, requireRoles('ADMIN'), async (c) => {
    const parsed = RutaGeneralCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ message: parsed.error.issues[0]?.message || 'Datos inválidos' }, 400);

    const existing = await deps.db.query.rutasGenerales.findFirst({
      where: and(
        eq(schema.rutasGenerales.origenId, parsed.data.origenId),
        eq(schema.rutasGenerales.destinoId, parsed.data.destinoId)
      ),
    });

    let routeId: number;
    if (existing) {
      if (existing.activo) {
        return c.json({ message: 'Esta ruta general ya existe' }, 409);
      }
      const [reactivated] = await deps.db
        .update(schema.rutasGenerales)
        .set({ activo: true })
        .where(eq(schema.rutasGenerales.id, existing.id))
        .returning();
      routeId = reactivated.id;
    } else {
      const [created] = await deps.db
        .insert(schema.rutasGenerales)
        .values({ origenId: parsed.data.origenId, destinoId: parsed.data.destinoId })
        .returning();
      routeId = created.id;
    }

    const full = await deps.db.execute(sql`
      SELECT
        rg.id,
        json_build_object('id', co.id, 'nombre', co.nombre) AS origen,
        json_build_object('id', cd.id, 'nombre', cd.nombre) AS destino
      FROM rutas_generales rg
      JOIN ciudades co ON co.id = rg.origen_id
      JOIN ciudades cd ON cd.id = rg.destino_id
      WHERE rg.id = ${routeId}
    `);
    const rows = extractRows(full);
    await deps.edgeCache?.invalidatePaths(['/api/rutas/generales']);
    return c.json(rows[0], 201);
  });

  app.get('/rutas/cooperativas/:ruc', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const res = await deps.db.execute(sql`
      SELECT
        rf.id,
        rf.precio,
        rf.cooperativa_ruc AS "cooperativaRuc",
        json_build_object(
          'id', rg.id,
          'origen', json_build_object('id', co.id, 'nombre', co.nombre),
          'destino', json_build_object('id', cd.id, 'nombre', cd.nombre)
        ) AS "rutaGeneral"
      FROM rutas_finales rf
      JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
      JOIN ciudades co ON co.id = rg.origen_id
      JOIN ciudades cd ON cd.id = rg.destino_id
      WHERE rf.cooperativa_ruc = ${ruc} AND rf.activo = true
      ORDER BY rf.id DESC
    `);
    return c.json(extractRows(res));
  });

  app.post('/rutas/cooperativas/:ruc', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const parsed = RutaFinalCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ message: parsed.error.issues[0]?.message || 'Datos inválidos' }, 400);

    const existing = await deps.db.query.rutasFinales.findFirst({
      where: and(
        eq(schema.rutasFinales.cooperativaRuc, ruc),
        eq(schema.rutasFinales.rutaGeneralId, parsed.data.rutaGeneralId)
      ),
    });
    if (existing) {
      if (existing.activo) {
        return c.json(
          {
            message:
              'Esta ruta ya está registrada para la cooperativa. Si necesitas corregir la tarifa, debe editarla un administrador.',
          },
          409
        );
      }
      const [reactivated] = await deps.db
        .update(schema.rutasFinales)
        .set({ activo: true, precio: parsed.data.precio })
        .where(eq(schema.rutasFinales.id, existing.id))
        .returning();
      return c.json(reactivated, 201);
    }

    const [created] = await deps.db
      .insert(schema.rutasFinales)
      .values({
        cooperativaRuc: ruc,
        rutaGeneralId: parsed.data.rutaGeneralId,
        precio: parsed.data.precio,
      })
      .returning();
    return c.json(created, 201);
  });

  app.put('/rutas/cooperativas/:ruc/:rutaId', authMw, requireRoles('ADMIN'), async (c) => {
    const ruc = c.req.param('ruc');
    const rutaId = Number(c.req.param('rutaId'));
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const parsed = RutaFinalUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ message: parsed.error.issues[0]?.message || 'Tarifa inválida' }, 400);
    }

    const [updated] = await deps.db
      .update(schema.rutasFinales)
      .set({ precio: parsed.data.precio })
      .where(and(eq(schema.rutasFinales.id, rutaId), eq(schema.rutasFinales.cooperativaRuc, ruc)))
      .returning();
    if (!updated) return c.json({ message: 'Ruta no encontrada' }, 404);
    return c.json(updated);
  });

  app.delete('/rutas/cooperativas/:ruc/:rutaId', authMw, requireRoles('ADMIN'), async (c) => {
    const ruc = c.req.param('ruc');
    const rutaId = Number(c.req.param('rutaId'));
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const [deleted] = await deps.db
      .update(schema.rutasFinales)
      .set({ activo: false })
      .where(and(eq(schema.rutasFinales.id, rutaId), eq(schema.rutasFinales.cooperativaRuc, ruc)))
      .returning();
    if (!deleted) return c.json({ message: 'Ruta no encontrada' }, 404);
    return c.body(null, 204);
  });

  // ==========================================
  // HORARIOS (Búsqueda SQL optimizada sin N+1 + SSE en tiempo real)
  // ==========================================
  app.get('/horarios/search', async (c) => {
    const cached = await deps.edgeCache?.match(c.req.raw);
    if (cached) return cached;

    const fecha = c.req.query('fecha');
    const origenId = Number(c.req.query('origenId'));
    const destinoId = Number(c.req.query('destinoId'));
    const horaMin = c.req.query('horaMin')?.trim();

    if (!fecha || !Number.isFinite(origenId) || !Number.isFinite(destinoId)) {
      return c.json({ message: 'Parámetros fecha, origenId y destinoId requeridos' }, 400);
    }

    const { fecha: hoy, hora: horaActual } = getNowInEcuador();
    if (fecha < hoy) {
      return c.json([]);
    }

    const horaMinFilter =
      horaMin && /^\d{2}:\d{2}$/.test(horaMin) ? sql`AND h.hora_salida >= ${horaMin}` : sql``;
    const horaHoyFilter = fecha === hoy ? sql`AND h.hora_salida > ${horaActual}` : sql``;

    const res = await deps.db.execute(sql`
      SELECT
        h.id AS "idHorario",
        h.fecha,
        h.hora_salida AS "horaSalida",
        h.activo,
        rf.precio,
        coop.ruc AS "cooperativaRuc",
        coop.nombre AS "cooperativaNombre",
        u.numero AS "unidadNumero",
        u.placa AS "unidadPlaca",
        u.marca AS "unidadMarca",
        u.modelo AS "unidadModelo",
        u.capacidad AS "unidadCapacidad",
        co.id AS "origenId",
        co.nombre AS "origenNombre",
        cd.id AS "destinoId",
        cd.nombre AS "destinoNombre",
        COUNT(CASE WHEN a.estado = 'DISPONIBLE' THEN 1 END)::int AS "asientosDisponiblesBd"
      FROM horarios h
      JOIN rutas_finales rf ON rf.id = h.ruta_final_id
      JOIN cooperativas coop ON coop.ruc = rf.cooperativa_ruc
      JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
      JOIN ciudades co ON co.id = rg.origen_id
      JOIN ciudades cd ON cd.id = rg.destino_id
      JOIN unidades u ON u.id = h.unidad_id
      LEFT JOIN asientos_horario a ON a.horario_id = h.id
      WHERE h.fecha = ${fecha}
        AND h.activo = true
        AND rf.activo = true
        AND coop.activo = true
        AND coop.estado = 'APROBADA'
        AND rg.origen_id = ${origenId}
        AND rg.destino_id = ${destinoId}
        ${horaHoyFilter}
        ${horaMinFilter}
      GROUP BY h.id, rf.precio, coop.ruc, coop.nombre, u.numero, u.placa, u.marca, u.modelo, u.capacidad, co.id, co.nombre, cd.id, cd.nombre
      ORDER BY h.hora_salida ASC
    `);

    const rows = extractRows<Record<string, unknown>>(res);
    const enriched = await Promise.all(
      rows.map(async (row) => {
        const hid = Number(row.idHorario);
        const locks = await deps.locks.getLocksForHorario(hid);
        const disponibles = Math.max(0, Number(row.asientosDisponiblesBd) - locks.size);
        const capacidad = Number(row.unidadCapacidad);
        const origenNombre = String(row.origenNombre);
        const destinoNombre = String(row.destinoNombre);
        const horaSalida = String(row.horaSalida);
        const duracionMinutos = estimateDurationMinutes(origenNombre, destinoNombre);
        const { horaLlegada, llegaDiaSiguiente } = computeArrival(horaSalida, duracionMinutos);
        return {
          idHorario: hid,
          fecha: row.fecha,
          horaSalida,
          horaLlegada,
          llegaDiaSiguiente,
          duracionMinutos,
          tipoServicio: deriveServiceType(capacidad),
          activo: Boolean(row.activo),
          precio: Number(row.precio),
          cooperativaRuc: row.cooperativaRuc,
          cooperativaNombre: row.cooperativaNombre,
          unidad: {
            numero: Number(row.unidadNumero),
            placa: row.unidadPlaca,
            marca: row.unidadMarca ? String(row.unidadMarca) : null,
            modelo: row.unidadModelo ? String(row.unidadModelo) : null,
            capacidad,
          },
          origen: { id: Number(row.origenId), nombre: origenNombre },
          destino: { id: Number(row.destinoId), nombre: destinoNombre },
          asientosDisponibles: disponibles,
          asientosReservados: locks.size,
        };
      })
    );

    const jsonRes = c.json(enriched.filter((h) => h.asientosDisponibles > 0));
    await deps.edgeCache?.put(c.req.raw, jsonRes, 15);
    return jsonRes;
  });

  app.get('/horarios/cooperativa/:ruc', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const page = Math.max(0, Number(c.req.query('page') || 0));
    const size = Math.min(100, Math.max(1, Number(c.req.query('size') || 20)));

    const res = await deps.db.execute(sql`
      SELECT
        h.id AS "idHorario",
        h.fecha,
        h.hora_salida AS "horaSalida",
        h.activo,
        h.conductor_cedula AS "conductorCedula",
        cond.nombre AS "conductorNombre",
        rf.id AS "rutaFinalId",
        rf.precio,
        u.id AS "unidadId",
        u.numero AS "unidadNumero",
        u.placa AS "unidadPlaca",
        u.capacidad AS "unidadCapacidad",
        co.nombre AS "origenNombre",
        cd.nombre AS "destinoNombre",
        COUNT(CASE WHEN a.estado = 'DISPONIBLE' THEN 1 END)::int AS "asientosDisponibles"
      FROM horarios h
      JOIN rutas_finales rf ON rf.id = h.ruta_final_id
      JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
      JOIN ciudades co ON co.id = rg.origen_id
      JOIN ciudades cd ON cd.id = rg.destino_id
      JOIN unidades u ON u.id = h.unidad_id
      LEFT JOIN conductores cond ON cond.cedula = h.conductor_cedula
      LEFT JOIN asientos_horario a ON a.horario_id = h.id
      WHERE rf.cooperativa_ruc = ${ruc}
      GROUP BY h.id, cond.nombre, rf.id, rf.precio, u.id, u.numero, u.placa, u.capacidad, co.nombre, cd.nombre
      ORDER BY h.fecha DESC, h.hora_salida DESC
      LIMIT ${size} OFFSET ${page * size}
    `);

    const countRes = await deps.db.execute(sql`
      SELECT count(*)::int AS total
      FROM horarios h
      JOIN rutas_finales rf ON rf.id = h.ruta_final_id
      WHERE rf.cooperativa_ruc = ${ruc}
    `);
    const totalRow = extractRows<{ total: number }>(countRes)[0];

    return c.json({
      content: extractRows(res),
      totalElements: Number(totalRow?.total ?? 0),
      page,
      size,
    });
  });

  app.post('/horarios/cooperativa/:ruc', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const parsed = HorarioCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ message: parsed.error.issues[0]?.message || 'Datos inválidos' }, 400);
    const d = parsed.data;

    const tramosRaw =
      d.salidasDia && d.salidasDia.length > 0
        ? d.salidasDia.map((s) => ({
            horaSalida: s.horaSalida.slice(0, 5),
            rutaFinalId: s.rutaFinalId ?? d.rutaFinalId,
          }))
        : [{ horaSalida: d.horaSalida!.slice(0, 5), rutaFinalId: d.rutaFinalId }];

    const tramos = [...tramosRaw].sort((a, b) => a.horaSalida.localeCompare(b.horaSalida));
    const distinctRutaIds = Array.from(new Set(tramos.map((t) => t.rutaFinalId)));

    const rutasValidas = await deps.db
      .select()
      .from(schema.rutasFinales)
      .where(
        and(
          eq(schema.rutasFinales.cooperativaRuc, ruc),
          eq(schema.rutasFinales.activo, true),
          inArray(schema.rutasFinales.id, distinctRutaIds)
        )
      );
    if (rutasValidas.length !== distinctRutaIds.length) {
      return c.json({ message: 'Una o más rutas seleccionadas no pertenecen a esta cooperativa' }, 404);
    }

    const unidad = await deps.db.query.unidades.findFirst({
      where: and(eq(schema.unidades.id, d.unidadId), eq(schema.unidades.cooperativaRuc, ruc)),
    });
    if (!unidad) return c.json({ message: 'Unidad no pertenece a esta cooperativa' }, 404);

    const conductor = await deps.db.query.conductores.findFirst({
      where: and(eq(schema.conductores.cedula, d.conductorCedula), eq(schema.conductores.cooperativaRuc, ruc)),
    });
    if (!conductor) return c.json({ message: 'Conductor no pertenece a esta cooperativa' }, 404);

    const fechas: string[] = [];
    if (d.isRecurrente) {
      if (!d.fechaFin || !d.diasSemana || d.diasSemana.length === 0) {
        return c.json({ message: 'fechaFin y diasSemana son requeridos para horarios recurrentes' }, 400);
      }
      if (d.fechaFin < d.fecha) {
        return c.json({ message: 'fechaFin no puede ser menor que fecha inicial' }, 400);
      }
      const cur = new Date(`${d.fecha}T12:00:00Z`);
      const end = new Date(`${d.fechaFin}T12:00:00Z`);
      while (cur <= end) {
        const isoDay = cur.getUTCDay() === 0 ? 7 : cur.getUTCDay();
        if (d.diasSemana.includes(isoDay)) {
          fechas.push(cur.toISOString().slice(0, 10));
        }
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
      if (fechas.length === 0) {
        return c.json({ message: 'Ninguna fecha en el rango coincide con los días seleccionados' }, 400);
      }
    } else {
      fechas.push(d.fecha);
    }

    if (fechas.length * tramos.length > 400) {
      return c.json({ message: 'Máximo 400 salidas por lote. Reduce el rango de fechas.' }, 400);
    }

    // Validar colisiones de la unidad en la misma fecha y hora
    const existingHorarios = await deps.db
      .select({ fecha: schema.horarios.fecha, horaSalida: schema.horarios.horaSalida })
      .from(schema.horarios)
      .where(
        and(
          eq(schema.horarios.unidadId, d.unidadId),
          eq(schema.horarios.activo, true),
          inArray(schema.horarios.fecha, fechas)
        )
      );
    const occupiedSet = new Set(existingHorarios.map((e) => `${e.fecha}|${e.horaSalida.slice(0, 5)}`));
    for (const fecha of fechas) {
      for (const tramo of tramos) {
        if (occupiedSet.has(`${fecha}|${tramo.horaSalida}`)) {
          return c.json(
            { message: `La unidad ya tiene una salida programada el ${fecha} a las ${tramo.horaSalida}` },
            409
          );
        }
      }
    }

    const createdIds: number[] = [];
    await deps.db.transaction(async (tx) => {
      for (const fecha of fechas) {
        for (const tramo of tramos) {
          const [h] = await tx
            .insert(schema.horarios)
            .values({
              rutaFinalId: tramo.rutaFinalId,
              unidadId: d.unidadId,
              conductorCedula: d.conductorCedula,
              fecha,
              horaSalida: tramo.horaSalida,
              activo: true,
            })
            .returning();

          const seatRows = Array.from({ length: unidad.capacidad }, (_, idx) => ({
            horarioId: h.id,
            numeroAsiento: idx + 1,
            estado: 'DISPONIBLE',
          }));
          await tx.insert(schema.asientosHorario).values(seatRows);
          createdIds.push(h.id);
        }
      }
    });

    const created = await deps.db.select().from(schema.horarios).where(inArray(schema.horarios.id, createdIds));
    return c.json(created, 201);
  });

  app.patch('/horarios/cooperativa/:ruc/:id/toggle-status', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const ruc = c.req.param('ruc');
    const id = Number(c.req.param('id'));
    const denied = ensureCoopAccess(c, ruc);
    if (denied) return denied;

    const existing = await deps.db
      .select({ h: schema.horarios })
      .from(schema.horarios)
      .innerJoin(schema.rutasFinales, eq(schema.horarios.rutaFinalId, schema.rutasFinales.id))
      .where(and(eq(schema.horarios.id, id), eq(schema.rutasFinales.cooperativaRuc, ruc)));

    if (!existing[0]) return c.json({ message: 'Horario no encontrado' }, 404);
    const [updated] = await deps.db
      .update(schema.horarios)
      .set({ activo: !existing[0].h.activo })
      .where(eq(schema.horarios.id, id))
      .returning();
    return c.json(updated);
  });

  app.get('/horarios/:id', async (c) => {
    const id = Number(c.req.param('id'));
    const res = await deps.db.execute(sql`
      SELECT
        h.id AS "idHorario",
        h.fecha,
        h.hora_salida AS "horaSalida",
        h.activo,
        rf.precio,
        coop.ruc AS "cooperativaRuc",
        coop.nombre AS "cooperativaNombre",
        u.numero AS "unidadNumero",
        u.placa AS "unidadPlaca",
        u.capacidad AS "unidadCapacidad",
        co.nombre AS "origenNombre",
        cd.nombre AS "destinoNombre"
      FROM horarios h
      JOIN rutas_finales rf ON rf.id = h.ruta_final_id
      JOIN cooperativas coop ON coop.ruc = rf.cooperativa_ruc
      JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
      JOIN ciudades co ON co.id = rg.origen_id
      JOIN ciudades cd ON cd.id = rg.destino_id
      JOIN unidades u ON u.id = h.unidad_id
      WHERE h.id = ${id}
      LIMIT 1
    `);
    const row = extractRows(res)[0];
    if (!row) return c.json({ message: 'Horario no encontrado' }, 404);
    return c.json(row);
  });

  app.get('/horarios/:id/asientos', async (c) => {
    const id = Number(c.req.param('id'));
    const currentUserId = await resolveOptionalUserId(deps, c.req.raw.headers);
    const seats = await getHorarioSeatsSnapshot(deps, id, currentUserId);
    return c.json(seats);
  });

  // Stream SSE en tiempo real para el mapa de asientos
  app.get('/horarios/:id/asientos/stream', sseLimiter, async (c) => {
    const horarioId = Number(c.req.param('id'));
    const currentUserId = await resolveOptionalUserId(deps, c.req.raw.headers);
    return streamSSE(c, async (stream) => {
      const initial = await getHorarioSeatsSnapshot(deps, horarioId, currentUserId);
      let lastSerialized = JSON.stringify(initial);
      await stream.writeSSE({
        event: 'snapshot',
        data: lastSerialized,
      });

      if (deps.ssePollIntervalMs && deps.ssePollIntervalMs > 0) {
        let closed = false;
        const maxMs = deps.sseMaxDurationMs ?? 20_000;
        const startedAt = Date.now();
        let resolveAbort: (() => void) | null = null;
        stream.onAbort(() => {
          closed = true;
          resolveAbort?.();
        });

        while (!closed && Date.now() - startedAt < maxMs) {
          await new Promise<void>((resolve) => {
            resolveAbort = resolve;
            const t = setTimeout(resolve, deps.ssePollIntervalMs);
            if (closed) {
              clearTimeout(t);
              resolve();
            }
          });
          resolveAbort = null;
          if (closed) break;

          try {
            const snapshot = await getHorarioSeatsSnapshot(deps, horarioId, currentUserId);
            const serialized = JSON.stringify(snapshot);
            if (serialized !== lastSerialized) {
              lastSerialized = serialized;
              await stream.writeSSE({
                event: 'snapshot',
                data: serialized,
              });
            } else {
              await stream.writeSSE({ event: 'ping', data: String(Date.now()) });
            }
          } catch {
            break;
          }
        }
        return;
      }

      const unsubscribe = deps.realtime.subscribe(horarioId, async (evt) => {
        const snapshot = await getHorarioSeatsSnapshot(deps, horarioId, currentUserId);
        await stream.writeSSE({
          event: 'seat_update',
          data: JSON.stringify({ event: evt, asientos: snapshot }),
        });
      });

      const heartbeat = setInterval(() => {
        stream.writeSSE({ event: 'ping', data: String(Date.now()) }).catch(() => {});
      }, 20_000);

      stream.onAbort(() => {
        clearInterval(heartbeat);
        unsubscribe();
      });

      // Mantener conexión abierta hasta que el cliente cierre
      await new Promise<void>((resolve) => {
        stream.onAbort(() => resolve());
      });
    });
  });

  return app;
}

export async function getHorarioSeatsSnapshot(
  deps: AppDeps,
  horarioId: number,
  currentUserId: string | null = null
) {
  const rows = await deps.db
    .select()
    .from(schema.asientosHorario)
    .where(eq(schema.asientosHorario.horarioId, horarioId))
    .orderBy(schema.asientosHorario.numeroAsiento);

  const locks = await deps.locks.getLocksForHorario(horarioId);

  return rows.map((row) => {
    const lock = locks.get(row.numeroAsiento);
    const effectiveEstado =
      row.estado === 'DISPONIBLE' && lock ? 'RESERVADO' : row.estado;
    return {
      id: row.id,
      numeroAsiento: row.numeroAsiento,
      estado: effectiveEstado,
      boletoId: row.boletoId,
      esMio: Boolean(currentUserId && lock && lock.holderId === currentUserId),
      tiempoRestanteSegundos: lock?.ttlSeconds ?? null,
    };
  });
}
