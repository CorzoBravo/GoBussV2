import { Hono } from 'hono';
import { eq, sql } from 'drizzle-orm';
import { extractRows, schema } from '../db/pg';
import {
  createAuthMiddleware,
  createRateLimitMiddleware,
  requireRoles,
  type AppDeps,
  type AppEnv,
} from '../middleware/auth-guard';
import { fetchClima, fetchFeriadosEcuador } from '../services/external-data';
import { nearestCity, readCloudflareGeo } from '../services/geo-risk';
import { getNowInEcuador } from '../utils/datetime';

function shiftIsoDay(isoDay: string, deltaDays: number): string {
  const d = new Date(`${isoDay}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function formatShortDateEs(isoDay: string): string {
  const [, mm, dd] = isoDay.split('-');
  return dd && mm ? `${dd}/${mm}` : isoDay;
}

export function buildUbicacionRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const authMw = createAuthMiddleware(deps);
  const climaLimiter = createRateLimitMiddleware(deps.locks, 'clima', 60, 60);

  // Panel personalizado del pasajero con detección por GPS opcional o IP de Cloudflare
  app.get('/pasajero/inicio', authMw, requireRoles('USUARIO'), async (c) => {
    const u = c.get('currentUser');
    const latRaw = c.req.query('lat');
    const lngRaw = c.req.query('lng');

    const parsedLat = latRaw !== undefined && latRaw.trim() !== '' ? Number(latRaw) : NaN;
    const parsedLng = lngRaw !== undefined && lngRaw.trim() !== '' ? Number(lngRaw) : NaN;
    const hasValidGps =
      Number.isFinite(parsedLat) &&
      Number.isFinite(parsedLng) &&
      Math.abs(parsedLat) <= 90 &&
      Math.abs(parsedLng) <= 180;

    const geo = (deps.resolveGeo ?? readCloudflareGeo)(c.req.raw);

    const ciudadesList = await deps.db
      .select({
        id: schema.ciudades.id,
        nombre: schema.ciudades.nombre,
        latitud: schema.ciudades.latitud,
        longitud: schema.ciudades.longitud,
      })
      .from(schema.ciudades)
      .where(eq(schema.ciudades.activo, true));

    let fuente: 'GPS' | 'IP' | 'HISTORIAL' | 'NINGUNA' = 'NINGUNA';
    let ciudadCercana: { id: number; nombre: string; distanciaKm: number } | null = null;

    if (hasValidGps) {
      const candidate = nearestCity(parsedLat, parsedLng, ciudadesList);
      if (candidate && candidate.distanciaKm <= 200) {
        ciudadCercana = candidate;
        fuente = 'GPS';
      }
    }

    if (!ciudadCercana && geo.latitude !== null && geo.longitude !== null) {
      const candidate = nearestCity(geo.latitude, geo.longitude, ciudadesList);
      if (candidate && candidate.distanciaKm <= 200) {
        ciudadCercana = candidate;
        fuente = 'IP';
      }
    }

    if (!ciudadCercana) {
      const histRes = await deps.db.execute(sql`
        SELECT co.id, co.nombre
        FROM boletos b
        JOIN horarios h ON h.id = b.horario_id
        JOIN rutas_finales rf ON rf.id = h.ruta_final_id
        JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
        JOIN ciudades co ON co.id = rg.origen_id
        WHERE b.usuario_id = ${u.id}
          AND b.estado <> 'CANCELADO'
          AND co.activo = true
        GROUP BY co.id, co.nombre
        ORDER BY COUNT(b.id) DESC, MAX(b.fecha_viaje) DESC
        LIMIT 1
      `);
      const histCity = extractRows<{ id: number; nombre: string }>(histRes)[0];
      if (histCity) {
        ciudadCercana = { id: Number(histCity.id), nombre: String(histCity.nombre), distanciaKm: 0 };
        fuente = 'HISTORIAL';
      }
    }

    const { fecha: hoy, hora: horaActual } = getNowInEcuador();
    const fin7 = shiftIsoDay(hoy, 7);
    const fin21 = shiftIsoDay(hoy, 21);
    const since60Iso = new Date(Date.now() - 60 * 86400_000).toISOString();

    // Salen hoy desde la ciudad detectada
    const salenHoy: Array<{
      idHorario: number;
      fecha: string;
      horaSalida: string;
      destino: { id: number; nombre: string };
      cooperativaNombre: string;
      precio: number;
      asientosDisponibles: number;
    }> = [];

    if (ciudadCercana) {
      const todayRes = await deps.db.execute(sql`
        SELECT
          h.id AS "idHorario",
          h.fecha,
          h.hora_salida AS "horaSalida",
          cd.id AS "destinoId",
          cd.nombre AS "destinoNombre",
          coop.nombre AS "cooperativaNombre",
          rf.precio,
          COUNT(CASE WHEN a.estado = 'DISPONIBLE' THEN 1 END)::int AS "asientosDisponiblesBd"
        FROM horarios h
        JOIN rutas_finales rf ON rf.id = h.ruta_final_id
        JOIN cooperativas coop ON coop.ruc = rf.cooperativa_ruc
        JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
        JOIN ciudades cd ON cd.id = rg.destino_id
        LEFT JOIN asientos_horario a ON a.horario_id = h.id
        WHERE rg.origen_id = ${ciudadCercana.id}
          AND h.fecha = ${hoy}
          AND h.hora_salida > ${horaActual}
          AND h.activo = true
          AND rf.activo = true
          AND coop.activo = true
          AND coop.estado = 'APROBADA'
        GROUP BY h.id, h.fecha, h.hora_salida, cd.id, cd.nombre, coop.nombre, rf.precio
        ORDER BY h.hora_salida ASC
      `);

      const rows = extractRows<Record<string, unknown>>(todayRes);
      for (const row of rows) {
        if (salenHoy.length >= 6) break;
        const hid = Number(row.idHorario);
        const locks = await deps.locks.getLocksForHorario(hid);
        const disponibles = Math.max(0, Number(row.asientosDisponiblesBd) - locks.size);
        if (disponibles <= 0) continue;
        salenHoy.push({
          idHorario: hid,
          fecha: String(row.fecha),
          horaSalida: String(row.horaSalida),
          destino: { id: Number(row.destinoId), nombre: String(row.destinoNombre) },
          cooperativaNombre: String(row.cooperativaNombre),
          precio: Number(row.precio),
          asientosDisponibles: disponibles,
        });
      }
    }

    // Rutas populares desde la ciudad detectada (últimos 60 días)
    let rutasPopulares: Array<{
      origen: { id: number; nombre: string };
      destino: { id: number; nombre: string };
      precioDesde: number;
      boletos: number;
    }> = [];

    if (ciudadCercana) {
      const popRes = await deps.db.execute(sql`
        SELECT
          co.id AS "origenId",
          co.nombre AS "origenNombre",
          cd.id AS "destinoId",
          cd.nombre AS "destinoNombre",
          MIN(rf.precio)::float8 AS "precioDesde",
          COUNT(b.id) FILTER (
            WHERE b.estado <> 'CANCELADO' AND b.fecha_compra >= ${since60Iso}::timestamptz
          )::int AS boletos
        FROM rutas_generales rg
        JOIN ciudades co ON co.id = rg.origen_id
        JOIN ciudades cd ON cd.id = rg.destino_id
        JOIN rutas_finales rf ON rf.ruta_general_id = rg.id AND rf.activo = true
        JOIN cooperativas coop ON coop.ruc = rf.cooperativa_ruc AND coop.activo = true AND coop.estado = 'APROBADA'
        LEFT JOIN horarios h ON h.ruta_final_id = rf.id
        LEFT JOIN boletos b ON b.horario_id = h.id
        WHERE rg.origen_id = ${ciudadCercana.id}
          AND rg.activo = true
        GROUP BY co.id, co.nombre, cd.id, cd.nombre
        ORDER BY boletos DESC, "precioDesde" ASC
        LIMIT 5
      `);
      rutasPopulares = extractRows<Record<string, unknown>>(popRes).map((r) => ({
        origen: { id: Number(r.origenId), nombre: String(r.origenNombre) },
        destino: { id: Number(r.destinoId), nombre: String(r.destinoNombre) },
        precioDesde: Number(r.precioDesde),
        boletos: Number(r.boletos),
      }));
    }

    // Repetir viaje: rutas frecuentes del usuario
    const freqRes = await deps.db.execute(sql`
      SELECT
        co.id AS "origenId",
        co.nombre AS "origenNombre",
        cd.id AS "destinoId",
        cd.nombre AS "destinoNombre",
        COUNT(b.id)::int AS viajes,
        MAX(b.fecha_viaje) AS "ultimoViaje"
      FROM boletos b
      JOIN horarios h ON h.id = b.horario_id
      JOIN rutas_finales rf ON rf.id = h.ruta_final_id
      JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
      JOIN ciudades co ON co.id = rg.origen_id
      JOIN ciudades cd ON cd.id = rg.destino_id
      WHERE b.usuario_id = ${u.id}
        AND b.estado <> 'CANCELADO'
      GROUP BY co.id, co.nombre, cd.id, cd.nombre
      ORDER BY viajes DESC, "ultimoViaje" DESC
      LIMIT 4
    `);
    const viajesFrecuentes = extractRows<Record<string, unknown>>(freqRes).map((r) => ({
      origen: { id: Number(r.origenId), nombre: String(r.origenNombre) },
      destino: { id: Number(r.destinoId), nombre: String(r.destinoNombre) },
      viajes: Number(r.viajes),
      ultimoViaje: String(r.ultimoViaje),
    }));

    // Alertas: feriados de Ecuador próximos (21 días) + alta demanda desde la ciudad (7 días, >=70%)
    const years = [Number(hoy.slice(0, 4)), Number(fin21.slice(0, 4))];
    const feriadosRaw = await fetchFeriadosEcuador(deps.fetchExternal ?? fetch, years);
    const alertas: Array<{
      tipo: 'FERIADO' | 'ALTA_DEMANDA';
      titulo: string;
      detalle: string;
      fecha: string;
      idHorario?: number;
    }> = feriadosRaw
      .filter((f) => f.fecha >= hoy && f.fecha <= fin21)
      .slice(0, 4)
      .map((f) => ({
        tipo: 'FERIADO' as const,
        titulo: f.nombre,
        detalle: 'Se espera alta demanda: compra con anticipación.',
        fecha: f.fecha,
      }));

    if (ciudadCercana) {
      const demandRes = await deps.db.execute(sql`
        SELECT
          h.id AS "idHorario",
          h.fecha,
          h.hora_salida AS "horaSalida",
          co.nombre || ' → ' || cd.nombre AS ruta,
          COUNT(CASE WHEN a.estado IN ('OCUPADO', 'ABORDADO') THEN 1 END)::int AS ocupados,
          u.capacidad::int AS capacidad
        FROM horarios h
        JOIN rutas_finales rf ON rf.id = h.ruta_final_id
        JOIN cooperativas coop ON coop.ruc = rf.cooperativa_ruc
        JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
        JOIN ciudades co ON co.id = rg.origen_id
        JOIN ciudades cd ON cd.id = rg.destino_id
        JOIN unidades u ON u.id = h.unidad_id
        LEFT JOIN asientos_horario a ON a.horario_id = h.id
        WHERE rg.origen_id = ${ciudadCercana.id}
          AND h.fecha >= ${hoy}
          AND h.fecha <= ${fin7}
          AND h.activo = true
          AND rf.activo = true
          AND coop.activo = true
          AND coop.estado = 'APROBADA'
          AND (h.fecha > ${hoy} OR h.hora_salida > ${horaActual})
        GROUP BY h.id, h.fecha, h.hora_salida, co.nombre, cd.nombre, u.capacidad
        HAVING u.capacidad > 0
          AND (COUNT(CASE WHEN a.estado IN ('OCUPADO', 'ABORDADO') THEN 1 END)::float8 / u.capacidad) >= 0.70
        ORDER BY h.fecha ASC, h.hora_salida ASC
        LIMIT 3
      `);
      for (const row of extractRows<Record<string, unknown>>(demandRes)) {
        const pct = Math.min(
          100,
          Math.round((Number(row.ocupados) / Math.max(1, Number(row.capacidad))) * 100)
        );
        const fecha = String(row.fecha);
        const horaSalida = String(row.horaSalida);
        alertas.push({
          tipo: 'ALTA_DEMANDA',
          titulo: String(row.ruta),
          detalle: `${pct} % vendido · sale ${formatShortDateEs(fecha)} ${horaSalida}`,
          fecha,
          idHorario: Number(row.idHorario),
        });
      }
    }

    // Destino recomendado para el widget de clima
    let climaDestino: {
      ciudadId: number;
      nombre: string;
      motivo: 'PROXIMO_VIAJE' | 'RUTA_FRECUENTE' | 'RUTA_POPULAR';
    } | null = null;

    const nextTripRes = await deps.db.execute(sql`
      SELECT cd.id AS "ciudadId", cd.nombre
      FROM boletos b
      JOIN horarios h ON h.id = b.horario_id
      JOIN rutas_finales rf ON rf.id = h.ruta_final_id
      JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
      JOIN ciudades cd ON cd.id = rg.destino_id
      WHERE b.usuario_id = ${u.id}
        AND b.estado = 'EMITIDO'
        AND b.fecha_viaje >= ${hoy}
        AND (b.fecha_viaje > ${hoy} OR h.hora_salida > ${horaActual})
      ORDER BY b.fecha_viaje ASC, h.hora_salida ASC
      LIMIT 1
    `);
    const nextTrip = extractRows<{ ciudadId: number; nombre: string }>(nextTripRes)[0];

    if (nextTrip) {
      climaDestino = {
        ciudadId: Number(nextTrip.ciudadId),
        nombre: String(nextTrip.nombre),
        motivo: 'PROXIMO_VIAJE',
      };
    } else if (viajesFrecuentes[0]) {
      climaDestino = {
        ciudadId: viajesFrecuentes[0].destino.id,
        nombre: viajesFrecuentes[0].destino.nombre,
        motivo: 'RUTA_FRECUENTE',
      };
    } else if (rutasPopulares[0]) {
      climaDestino = {
        ciudadId: rutasPopulares[0].destino.id,
        nombre: rutasPopulares[0].destino.nombre,
        motivo: 'RUTA_POPULAR',
      };
    }

    return c.json({
      ubicacion: {
        fuente,
        pais: geo.country,
        ciudadIp: geo.city,
        ciudadCercana,
      },
      salenHoy,
      rutasPopulares,
      viajesFrecuentes,
      alertas,
      climaDestino,
    });
  });

  // Pronóstico público de 3 días cacheado por ciudad
  app.get('/clima', climaLimiter, async (c) => {
    const rawId = c.req.query('ciudadId')?.trim() ?? '';
    if (!/^\d+$/.test(rawId) || Number(rawId) <= 0) {
      return c.json({ message: 'Parámetro ciudadId inválido' }, 400);
    }
    const ciudadId = Number(rawId);

    const cached = await deps.edgeCache?.match(c.req.raw);
    if (cached) return cached;

    const ciudad = await deps.db.query.ciudades.findFirst({
      where: eq(schema.ciudades.id, ciudadId),
    });
    if (
      !ciudad ||
      !ciudad.activo ||
      ciudad.latitud === null ||
      ciudad.longitud === null
    ) {
      return c.json({ message: 'Ciudad no encontrada o sin coordenadas configuradas' }, 404);
    }

    try {
      const dias = await fetchClima(deps.fetchExternal ?? fetch, ciudad.latitud, ciudad.longitud);
      const res = c.json({
        ciudad: { id: ciudad.id, nombre: ciudad.nombre },
        dias,
      });
      await deps.edgeCache?.put(c.req.raw, res, 1800);
      return res;
    } catch (err) {
      console.warn(
        JSON.stringify({
          level: 'warn',
          event: 'open_meteo_unavailable',
          ciudadId,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      return c.json({ message: 'El pronóstico no está disponible en este momento.' }, 503);
    }
  });

  // Auditoría informativa de riesgo geográfico por compra (solo ADMIN y COOPERATIVA)
  app.get('/admin/compras-riesgo', authMw, requireRoles('ADMIN', 'COOPERATIVA'), async (c) => {
    const cur = c.get('currentUser');
    const rawLimit = Number(c.req.query('limit') || 20);
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.trunc(rawLimit))) : 20;
    const nivelRaw = c.req.query('nivel')?.trim().toUpperCase();
    if (nivelRaw && !['BAJO', 'MEDIO', 'ALTO'].includes(nivelRaw)) {
      return c.json({ message: 'Nivel de riesgo inválido. Usa BAJO, MEDIO o ALTO.' }, 400);
    }

    const coopFilter =
      cur.role === 'COOPERATIVA' && cur.cooperativaRuc
        ? sql`AND rf.cooperativa_ruc = ${cur.cooperativaRuc}`
        : sql``;
    const nivelFilter = nivelRaw ? sql`AND a.riesgo_nivel = ${nivelRaw}` : sql``;

    const res = await deps.db.execute(sql`
      SELECT
        a.id,
        a.created_at AS "createdAt",
        a.boleto_id AS "boletoId",
        u.name AS "pasajeroNombre",
        COALESCE(u.cedula, u.username) AS "pasajeroCedula",
        CASE
          WHEN co.nombre IS NOT NULL AND cd.nombre IS NOT NULL THEN co.nombre || ' → ' || cd.nombre
          ELSE NULL
        END AS ruta,
        a.pais,
        a.ciudad,
        a.proveedor_red AS "proveedorRed",
        a.asn,
        a.riesgo_puntaje AS "riesgoPuntaje",
        a.riesgo_nivel AS "riesgoNivel",
        a.senales_json AS "senalesJson",
        a.distancia_gps_ip_km AS "distanciaGpsIpKm"
      FROM compras_geo_auditoria a
      JOIN "user" u ON u.id = a.usuario_id
      LEFT JOIN boletos b ON b.id = a.boleto_id
      LEFT JOIN horarios h ON h.id = b.horario_id
      LEFT JOIN rutas_finales rf ON rf.id = h.ruta_final_id
      LEFT JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
      LEFT JOIN ciudades co ON co.id = rg.origen_id
      LEFT JOIN ciudades cd ON cd.id = rg.destino_id
      WHERE 1 = 1
        ${coopFilter}
        ${nivelFilter}
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT ${limit}
    `);

    const rows = extractRows<Record<string, unknown>>(res);
    return c.json(
      rows.map((r) => {
        let senales: string[] = [];
        try {
          const parsed = JSON.parse(String(r.senalesJson || '[]'));
          if (Array.isArray(parsed)) senales = parsed.map(String);
        } catch {
          senales = [];
        }
        return {
          id: Number(r.id),
          createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
          boletoId: r.boletoId !== null && r.boletoId !== undefined ? Number(r.boletoId) : null,
          pasajeroNombre: String(r.pasajeroNombre),
          pasajeroCedula: String(r.pasajeroCedula),
          ruta: r.ruta ? String(r.ruta) : null,
          pais: r.pais ? String(r.pais) : null,
          ciudad: r.ciudad ? String(r.ciudad) : null,
          proveedorRed: r.proveedorRed ? String(r.proveedorRed) : null,
          asn: r.asn !== null && r.asn !== undefined ? Number(r.asn) : null,
          riesgoPuntaje: Number(r.riesgoPuntaje ?? 0),
          riesgoNivel: String(r.riesgoNivel ?? 'BAJO'),
          senales,
          distanciaGpsIpKm:
            r.distanciaGpsIpKm !== null && r.distanciaGpsIpKm !== undefined
              ? Number(r.distanciaGpsIpKm)
              : null,
        };
      })
    );
  });

  return app;
}
