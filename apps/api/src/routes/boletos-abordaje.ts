import { Hono } from 'hono';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  AbordajeSincronizarSchema,
  AbordajeVerificarSchema,
  BoletoCreateSchema,
  ReservaAsientosSchema,
  signTicketPayload,
  verifyTicketToken,
  type TicketQrPayload,
} from '@gobuss/shared';
import { extractRows, schema } from '../db/pg';
import {
  createAuthMiddleware,
  createRateLimitMiddleware,
  requireRoles,
  type AppDeps,
  type AppEnv,
} from '../middleware/auth-guard';
import type { TicketPdfInput } from '../services/pdf-types';
import { computeGeoRisk, readCloudflareGeo } from '../services/geo-risk';
import { buildWalletMetadata, generateApplePkpassBuffer } from '../services/wallet-pass';
import { hasHorarioDeparted, hoursUntilDeparture } from '../utils/datetime';

export function buildBoletosAbordajeRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const authMw = createAuthMiddleware(deps);
  const reserveLimiter = createRateLimitMiddleware(deps, 'reserve', 40, 60);
  const boletoLimiter = createRateLimitMiddleware(deps, 'boletos', 20, 60);

  // ==========================================
  // RESERVAS TEMPORALES EN REDIS (TTL 15m + SSE)
  // ==========================================
  app.post('/reservas', authMw, reserveLimiter, requireRoles('USUARIO', 'ADMIN'), async (c) => {
    const u = c.get('currentUser');
    const unverified = requireVerifiedEmail(u);
    if (unverified) return c.json(unverified, 403);
    const parsed = ReservaAsientosSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ message: parsed.error.issues[0]?.message || 'Datos inválidos' }, 400);

    const { horarioId, asientosNumeros } = parsed.data;

    const horario = await deps.db.query.horarios.findFirst({
      where: and(eq(schema.horarios.id, horarioId), eq(schema.horarios.activo, true)),
    });
    if (!horario) {
      return c.json({ message: 'Horario no encontrado o inactivo' }, 404);
    }
    if (hasHorarioDeparted(horario.fecha, horario.horaSalida)) {
      return c.json(
        { message: 'No se pueden reservar asientos de un horario cuya hora de salida ya pasó' },
        400
      );
    }

    // Verificar que todos los asientos existen y están DISPONIBLE en Postgres
    const rows = await deps.db
      .select()
      .from(schema.asientosHorario)
      .where(
        and(
          eq(schema.asientosHorario.horarioId, horarioId),
          inArray(schema.asientosHorario.numeroAsiento, asientosNumeros)
        )
      );

    if (rows.length !== asientosNumeros.length) {
      return c.json({ message: 'Algunos asientos solicitados no existen en este horario' }, 400);
    }

    const occupied = rows.filter((r) => r.estado !== 'DISPONIBLE');
    if (occupied.length > 0) {
      return c.json(
        { message: `El asiento ${occupied[0].numeroAsiento} ya está ocupado o abordado` },
        409
      );
    }

    // Lock atómico (Durable Object / Postgres / Redis) con tope de asientos por pasajero
    const lockRes = await deps.locks.acquire(horarioId, asientosNumeros, u.id, 900);
    if (!lockRes.ok) {
      if (lockRes.limitExceeded) {
        return c.json(
          {
            message: `Solo puedes mantener hasta ${lockRes.maxSeats} asientos reservados simultáneamente en este horario`,
          },
          400
        );
      }
      return c.json(
        {
          message: `El asiento ${lockRes.conflictSeats.join(', ')} está reservado temporalmente por otro pasajero`,
        },
        409
      );
    }

    await deps.realtime.publish({
      horarioId,
      tipo: 'RESERVED',
      asientos: asientosNumeros,
      timestamp: new Date().toISOString(),
    });

    return c.json({
      ok: true,
      horarioId,
      asientosNumeros,
      ttlSeconds: 900,
    });
  });

  app.delete('/reservas', authMw, requireRoles('USUARIO', 'ADMIN'), async (c) => {
    const u = c.get('currentUser');
    const parsed = ReservaAsientosSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ message: 'Datos inválidos' }, 400);

    await deps.locks.release(parsed.data.horarioId, parsed.data.asientosNumeros, u.id);
    await deps.realtime.publish({
      horarioId: parsed.data.horarioId,
      tipo: 'RELEASED',
      asientos: parsed.data.asientosNumeros,
      timestamp: new Date().toISOString(),
    });
    return c.json({ ok: true });
  });

  // ==========================================
  // COMPRA SIMULADA + EMISIÓN QR Ed25519 + PDF TYPST + BREVO QUEUE
  // ==========================================
  app.post('/boletos', authMw, boletoLimiter, requireRoles('USUARIO'), async (c) => {
    const u = c.get('currentUser');
    const unverified = requireVerifiedEmail(u);
    if (unverified) return c.json(unverified, 403);
    const parsed = BoletoCreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ message: parsed.error.issues[0]?.message || 'Datos inválidos' }, 400);

    const { horarioId, asientosNumeros } = parsed.data;
    // La clave se ata al usuario: evita que otro usuario recupere el boleto (y su QR) enviando la misma clave
    const idempotencyKey = `${u.id}:${
      parsed.data.idempotencyKey || `${horarioId}-${asientosNumeros.slice().sort().join('-')}`
    }`;

    // Verificar idempotencia antes de tocar locks
    const existingIdem = await deps.db.query.boletos.findFirst({
      where: eq(schema.boletos.idempotencyKey, idempotencyKey),
    });
    if (existingIdem) {
      return c.json(formatBoletoResponse(existingIdem, null), 200);
    }

    // Verificar propiedad de reserva en Redis
    const ownership = await deps.locks.verifyOwnership(horarioId, asientosNumeros, u.id);
    if (!ownership.ok) {
      return c.json({ message: ownership.reason }, 409);
    }

    const detailsRes = await deps.db.execute(sql`
      SELECT
        h.id, h.fecha, h.hora_salida AS "horaSalida", h.activo,
        rf.precio, coop.ruc, coop.nombre AS "coopNombre",
        co.nombre AS origen, cd.nombre AS destino,
        uni.placa AS "unidadPlaca"
      FROM horarios h
      JOIN rutas_finales rf ON rf.id = h.ruta_final_id
      JOIN cooperativas coop ON coop.ruc = rf.cooperativa_ruc
      JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
      JOIN ciudades co ON co.id = rg.origen_id
      JOIN ciudades cd ON cd.id = rg.destino_id
      JOIN unidades uni ON uni.id = h.unidad_id
      WHERE h.id = ${horarioId}
      LIMIT 1
    `);
    const info = extractRows<Record<string, unknown>>(detailsRes)[0];
    if (!info || !info.activo) {
      return c.json({ message: 'Horario no encontrado o inactivo' }, 404);
    }
    if (hasHorarioDeparted(String(info.fecha), String(info.horaSalida))) {
      await deps.locks.release(horarioId, asientosNumeros, u.id);
      return c.json(
        { message: 'No se puede comprar un boleto para un viaje cuya hora de salida ya pasó' },
        400
      );
    }

    const montoTotal = Number(info.precio) * asientosNumeros.length;
    const payResult = await deps.payment.charge({
      userId: u.id,
      amount: montoTotal,
      idempotencyKey,
    });

    const jti = crypto.randomUUID();
    const fechaViaje = String(info.fecha);
    const horaSalida = String(info.horaSalida);
    const expUnix = Math.floor(new Date(`${fechaViaje}T23:59:59Z`).getTime() / 1000) + 86400; // Válido hasta fin del día siguiente al viaje

    let createdBoleto: typeof schema.boletos.$inferSelect | null = null;
    try {
      await deps.db.transaction(async (tx) => {
        // Bloqueo pesimista FOR UPDATE en Postgres para garantizar consistencia absoluta
        const lockedSeatsRes = await tx.execute(sql`
          SELECT id, numero_asiento, estado
          FROM asientos_horario
          WHERE horario_id = ${horarioId}
            AND numero_asiento IN (${sql.join(asientosNumeros.map((n) => sql`${n}`), sql`, `)})
          FOR UPDATE
        `);
        const lockedSeats = extractRows<{
          id: number;
          numero_asiento: number;
          estado: string;
        }>(lockedSeatsRes);

        if (lockedSeats.length !== asientosNumeros.length) {
          throw new Error('SEATS_INVALID');
        }
        const conflict = lockedSeats.find((s) => s.estado !== 'DISPONIBLE');
        if (conflict) {
          throw new Error(`SEAT_CONFLICT:${conflict.numero_asiento}`);
        }

        const [inserted] = await tx
          .insert(schema.boletos)
          .values({
            jti,
            usuarioId: u.id,
            usuarioCedula: u.cedula || u.username,
            horarioId,
            fechaViaje,
            cantidadAsientos: asientosNumeros.length,
            asientosJson: JSON.stringify(asientosNumeros),
            monto: montoTotal,
            estado: 'EMITIDO',
            qrToken: 'PENDING',
            paymentRef: payResult.paymentRef,
            idempotencyKey,
          })
          .returning();

        const qrPayload: TicketQrPayload = {
          v: 1,
          jti,
          bid: inserted.id,
          hid: horarioId,
          ruc: String(info.ruc),
          ori: String(info.origen),
          dst: String(info.destino),
          fec: fechaViaje,
          hor: horaSalida,
          s: asientosNumeros,
          ced: u.cedula || u.username,
          nom: u.name,
          exp: expUnix,
        };
        const qrToken = signTicketPayload(qrPayload, deps.config.ed25519PrivateKey);

        const [finalBoleto] = await tx
          .update(schema.boletos)
          .set({ qrToken })
          .where(eq(schema.boletos.id, inserted.id))
          .returning();

        await tx
          .update(schema.asientosHorario)
          .set({ estado: 'OCUPADO', boletoId: finalBoleto.id })
          .where(
            and(
              eq(schema.asientosHorario.horarioId, horarioId),
              inArray(schema.asientosHorario.numeroAsiento, asientosNumeros)
            )
          );

        createdBoleto = finalBoleto;
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.startsWith('SEAT_CONFLICT:') || msg === 'SEATS_INVALID') {
        await deps.payment
          .refund({ paymentRef: payResult.paymentRef, amount: montoTotal })
          .catch((refundErr) =>
            console.error(
              JSON.stringify({
                level: 'error',
                event: 'refund_after_failed_purchase',
                paymentRef: payResult.paymentRef,
                error: refundErr instanceof Error ? refundErr.message : String(refundErr),
              })
            )
          );
      }
      if (msg.startsWith('SEAT_CONFLICT:')) {
        return c.json({ message: `El asiento ${msg.split(':')[1]} ya fue comprado` }, 409);
      }
      throw err;
    }

    if (!createdBoleto) return c.json({ message: 'No se pudo emitir el boleto' }, 500);
    const boleto: typeof schema.boletos.$inferSelect = createdBoleto;

    await deps.locks.forceRelease(horarioId, asientosNumeros);
    await deps.realtime.publish({
      horarioId,
      tipo: 'PURCHASED',
      asientos: asientosNumeros,
      timestamp: new Date().toISOString(),
    });

    const pdfInput: TicketPdfInput = {
      idBoleto: boleto.id,
      jti: boleto.jti,
      cooperativaNombre: String(info.coopNombre),
      cooperativaRuc: String(info.ruc),
      pasajeroNombre: u.name,
      pasajeroCedula: u.cedula || u.username,
      pasajeroCorreo: u.email,
      origen: String(info.origen),
      destino: String(info.destino),
      fechaViaje,
      horaSalida,
      unidadPlaca: String(info.unidadPlaca),
      asientos: asientosNumeros,
      monto: montoTotal,
      estado: boleto.estado,
      fechaCompra: boleto.fechaCompra.toISOString(),
      qrToken: boleto.qrToken,
    };

    await deps.emailQueue.enqueueTicketEmail({
      ticket: pdfInput,
      cooperativaNombre: String(info.coopNombre),
    });

    try {
      const geo = (deps.resolveGeo ?? readCloudflareGeo)(c.req.raw);
      const ctx = parsed.data.contexto;
      const gpsLat =
        ctx?.latitud !== undefined && Number.isFinite(ctx.latitud)
          ? Math.round(ctx.latitud * 100) / 100
          : null;
      const gpsLng =
        ctx?.longitud !== undefined && Number.isFinite(ctx.longitud)
          ? Math.round(ctx.longitud * 100) / 100
          : null;
      const risk = computeGeoRisk({
        geo,
        clientTimezone: ctx?.zonaHoraria ?? null,
        gpsLat,
        gpsLng,
      });
      if (risk.nivel === 'MEDIO' || risk.nivel === 'ALTO') {
        await deps.db.insert(schema.comprasGeoAuditoria).values({
          boletoId: boleto.id,
          usuarioId: u.id,
          pais: geo.country,
          region: geo.region,
          ciudad: geo.city,
          asn: geo.asn,
          proveedorRed: geo.asOrganization,
          zonaHorariaIp: geo.timezone,
          zonaHorariaCliente: ctx?.zonaHoraria ?? null,
          ipLatitud: geo.latitude,
          ipLongitud: geo.longitude,
          gpsLatitud: gpsLat,
          gpsLongitud: gpsLng,
          distanciaGpsIpKm: risk.distanciaGpsIpKm,
          riesgoPuntaje: risk.puntaje,
          riesgoNivel: risk.nivel,
          senalesJson: JSON.stringify(risk.senales),
        });
      }
    } catch (auditErr) {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'geo_audit_failed',
          boletoId: boleto.id,
          error: auditErr instanceof Error ? auditErr.message : String(auditErr),
        })
      );
    }

    return c.json(
      formatBoletoResponse(boleto, `${info.origen} - ${info.destino}`, horaSalida, String(info.coopNombre)),
      201
    );
  });

  app.get('/boletos/mis', authMw, requireRoles('USUARIO'), async (c) => {
    const u = c.get('currentUser');
    const res = await deps.db.execute(sql`
      SELECT
        b.id AS "idBoleto",
        b.jti,
        b.usuario_cedula AS "usuarioCedula",
        b.horario_id AS "horarioId",
        b.fecha_viaje AS "fechaViaje",
        b.fecha_compra AS "fechaCompra",
        b.cantidad_asientos AS "cantidadAsientos",
        b.asientos_json AS "asientosJson",
        b.monto,
        b.monto_reembolso AS "montoReembolso",
        b.estado,
        b.qr_token AS "qrToken",
        b.abordado_at AS "abordadoAt",
        h.hora_salida AS "horaSalida",
        coop.nombre AS "cooperativaNombre",
        co.nombre || ' - ' || cd.nombre AS "rutaInfo"
      FROM boletos b
      JOIN horarios h ON h.id = b.horario_id
      JOIN rutas_finales rf ON rf.id = h.ruta_final_id
      JOIN cooperativas coop ON coop.ruc = rf.cooperativa_ruc
      JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
      JOIN ciudades co ON co.id = rg.origen_id
      JOIN ciudades cd ON cd.id = rg.destino_id
      WHERE b.usuario_id = ${u.id}
      ORDER BY b.fecha_compra DESC
    `);

    const rows = extractRows<Record<string, unknown>>(res);
    return c.json(
      rows.map((r) => ({
        ...r,
        asientos: JSON.parse(String(r.asientosJson || '[]')) as number[],
        activo: r.estado !== 'CANCELADO',
      }))
    );
  });

  app.patch('/boletos/:id/cancelar', authMw, requireRoles('USUARIO'), async (c) => {
    const u = c.get('currentUser');
    const id = Number(c.req.param('id'));

    const res = await deps.db.execute(sql`
      SELECT b.*, h.hora_salida AS "horaSalida"
      FROM boletos b
      JOIN horarios h ON h.id = b.horario_id
      WHERE b.id = ${id}
      LIMIT 1
    `);
    const row = extractRows<Record<string, unknown>>(res)[0];
    if (!row) return c.json({ message: 'Boleto no encontrado' }, 404);
    if (String(row.usuario_id) !== u.id) {
      return c.json({ message: 'No tienes permiso para cancelar este boleto' }, 403);
    }
    if (row.estado === 'CANCELADO') {
      return c.json({ message: 'El boleto ya fue cancelado' }, 409);
    }
    if (row.estado === 'ABORDADO') {
      return c.json({ message: 'No se puede cancelar un boleto ya abordado' }, 409);
    }

    if (hasHorarioDeparted(String(row.fecha_viaje), String(row.horaSalida))) {
      return c.json({ message: 'No se puede cancelar un viaje cuya hora de salida ya pasó' }, 400);
    }

    const hoursLeft = hoursUntilDeparture(String(row.fecha_viaje), String(row.horaSalida));
    const montoReembolso = hoursLeft >= 24 ? Number(row.monto) : 0;

    const asientos = JSON.parse(String(row.asientos_json || '[]')) as number[];
    // Transición atómica: solo un cancelar concurrente puede pasar de EMITIDO a CANCELADO
    const cancelled = await deps.db.transaction(async (tx) => {
      const updated = await tx
        .update(schema.boletos)
        .set({ estado: 'CANCELADO', montoReembolso })
        .where(and(eq(schema.boletos.id, id), eq(schema.boletos.estado, 'EMITIDO')))
        .returning({ id: schema.boletos.id });
      if (updated.length === 0) return false;

      await tx
        .update(schema.asientosHorario)
        .set({ estado: 'DISPONIBLE', boletoId: null })
        .where(
          and(
            eq(schema.asientosHorario.horarioId, Number(row.horario_id)),
            eq(schema.asientosHorario.boletoId, id)
          )
        );
      return true;
    });
    if (!cancelled) {
      return c.json({ message: 'El boleto ya no se puede cancelar' }, 409);
    }

    if (montoReembolso > 0) {
      await deps.payment.refund({ paymentRef: String(row.payment_ref), amount: montoReembolso });
    }

    await deps.realtime.publish({
      horarioId: Number(row.horario_id),
      tipo: 'CANCELLED',
      asientos,
      timestamp: new Date().toISOString(),
    });

    return c.json({ ok: true, estado: 'CANCELADO', montoReembolso });
  });

  // Descarga PDF compilado por Typst en memoria
  app.get('/boletos/:id/pdf', authMw, async (c) => {
    const u = c.get('currentUser');
    const id = Number(c.req.param('id'));
    const full = await loadFullTicket(deps, id);
    if (!full) return c.json({ message: 'Boleto no encontrado' }, 404);

    if (!canAccessTicket(u, full.usuarioId, full.cooperativaRuc)) {
      return c.json({ message: 'Sin permiso para descargar este boleto' }, 403);
    }

    const pdfBytes = await deps.pdf.generateTicketPdf(full.pdfInput);
    return new Response(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="boleto_${id}.pdf"`,
      },
    });
  });

  // Google Wallet + Apple Wallet metadata
  app.get('/boletos/:id/wallet', authMw, async (c) => {
    const u = c.get('currentUser');
    const id = Number(c.req.param('id'));
    const full = await loadFullTicket(deps, id);
    if (!full) return c.json({ message: 'Boleto no encontrado' }, 404);

    if (!canAccessTicket(u, full.usuarioId, full.cooperativaRuc)) {
      return c.json({ message: 'Sin permiso para consultar este pase' }, 403);
    }

    const wallet = await buildWalletMetadata(full.pdfInput, deps.config);
    return c.json(wallet);
  });

  // Descarga paquete Apple Wallet .pkpass en memoria
  app.get('/boletos/:id/wallet/apple.pkpass', authMw, async (c) => {
    const u = c.get('currentUser');
    const id = Number(c.req.param('id'));
    const full = await loadFullTicket(deps, id);
    if (!full) return c.json({ message: 'Boleto no encontrado' }, 404);

    if (!canAccessTicket(u, full.usuarioId, full.cooperativaRuc)) {
      return c.json({ message: 'Sin permiso para descargar este pase' }, 403);
    }

    const pkpassBytes = generateApplePkpassBuffer(full.pdfInput, deps.config);
    return new Response(Buffer.from(pkpassBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.apple.pkpass',
        'Content-Disposition': `attachment; filename="gobuss_boleto_${id}.pkpass"`,
      },
    });
  });

  // ==========================================
  // ABORDAJE VERIFICABLE (ONLINE + OFFLINE PWA CONDUCTOR)
  // ==========================================
  app.get('/abordaje/mis-horarios', authMw, requireRoles('CONDUCTOR', 'ADMIN'), async (c) => {
    const u = c.get('currentUser');
    const fecha = c.req.query('fecha');
    const condCedula = u.cedula || u.username;

    const filterFecha = fecha ? sql`AND h.fecha = ${fecha}` : sql``;
    const filterConductor = u.role === 'CONDUCTOR' ? sql`AND h.conductor_cedula = ${condCedula}` : sql``;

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
        cd.nombre AS "destinoNombre",
        COUNT(CASE WHEN a.estado IN ('OCUPADO', 'ABORDADO') THEN 1 END)::int AS "pasajerosConfirmados",
        COUNT(CASE WHEN a.estado = 'ABORDADO' THEN 1 END)::int AS "pasajerosAbordados"
      FROM horarios h
      JOIN rutas_finales rf ON rf.id = h.ruta_final_id
      JOIN cooperativas coop ON coop.ruc = rf.cooperativa_ruc
      JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
      JOIN ciudades co ON co.id = rg.origen_id
      JOIN ciudades cd ON cd.id = rg.destino_id
      JOIN unidades u ON u.id = h.unidad_id
      LEFT JOIN asientos_horario a ON a.horario_id = h.id
      WHERE h.activo = true
        ${filterConductor}
        ${filterFecha}
      GROUP BY h.id, rf.precio, coop.ruc, coop.nombre, u.numero, u.placa, u.capacidad, co.nombre, cd.nombre
      ORDER BY h.fecha ASC, h.hora_salida ASC
    `);

    return c.json(extractRows(res));
  });

  app.get(
    '/abordaje/horarios/:id/manifiesto',
    authMw,
    requireRoles('CONDUCTOR', 'COOPERATIVA', 'ADMIN'),
    async (c) => {
      const u = c.get('currentUser');
      const horarioId = Number(c.req.param('id'));

      const hCheck = await loadHorarioOwnership(deps, horarioId);
      if (!hCheck) return c.json({ message: 'Horario no encontrado' }, 404);
      if (!canOperateHorario(u, hCheck)) {
        return c.json({ message: 'No tienes autorización sobre este horario' }, 403);
      }

      const boletosList = await deps.db
        .select({
          idBoleto: schema.boletos.id,
          jti: schema.boletos.jti,
          pasajeroCedula: schema.boletos.usuarioCedula,
          pasajeroNombre: schema.user.name,
          asientosJson: schema.boletos.asientosJson,
          estado: schema.boletos.estado,
          abordadoAt: schema.boletos.abordadoAt,
        })
        .from(schema.boletos)
        .innerJoin(schema.user, eq(schema.boletos.usuarioId, schema.user.id))
        .where(eq(schema.boletos.horarioId, horarioId))
        .orderBy(desc(schema.boletos.id));

      return c.json({
        horarioId,
        publicKeyHex: deps.config.ed25519PublicKey,
        generadoAt: new Date().toISOString(),
        boletos: boletosList.map((b) => ({
          idBoleto: b.idBoleto,
          jti: b.jti,
          pasajeroCedula: b.pasajeroCedula,
          pasajeroNombre: b.pasajeroNombre,
          asientos: JSON.parse(b.asientosJson) as number[],
          estado: b.estado,
          abordadoAt: b.abordadoAt ? b.abordadoAt.toISOString() : null,
        })),
      });
    }
  );

  app.post(
    '/abordaje/verificar',
    authMw,
    requireRoles('CONDUCTOR', 'COOPERATIVA', 'ADMIN'),
    async (c) => {
      const u = c.get('currentUser');
      const parsed = AbordajeVerificarSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ message: 'QR inválido' }, 400);

      const outcome = await verifyAndBoardTicket(deps, {
        qrToken: parsed.data.qrToken,
        expectedHorarioId: parsed.data.horarioId,
        conductor: u,
        modo: parsed.data.modo,
        scannedAt: parsed.data.scannedAt ? new Date(parsed.data.scannedAt) : new Date(),
      });

      return c.json(outcome.body, outcome.status);
    }
  );

  app.post(
    '/abordaje/sincronizar',
    authMw,
    requireRoles('CONDUCTOR', 'COOPERATIVA', 'ADMIN'),
    async (c) => {
      const u = c.get('currentUser');
      const parsed = AbordajeSincronizarSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ message: 'Carga de sincronización inválida' }, 400);

      const results = [];
      for (const evt of parsed.data.eventos) {
        const res = await verifyAndBoardTicket(deps, {
          qrToken: evt.qrToken,
          expectedHorarioId: evt.horarioId,
          conductor: u,
          modo: 'OFFLINE_SYNC',
          scannedAt: new Date(evt.scannedAt),
        });
        results.push({
          horarioId: evt.horarioId,
          status: res.status,
          ...res.body,
        });
      }

      return c.json({ sincronizados: results.length, resultados: results });
    }
  );

  return app;
}

async function verifyAndBoardTicket(
  deps: AppDeps,
  params: {
    qrToken: string;
    expectedHorarioId?: number;
    conductor: { role: string; cedula: string | null; username: string; cooperativaRuc: string | null };
    modo: 'ONLINE' | 'OFFLINE_SYNC';
    scannedAt: Date;
  }
): Promise<{ status: 200 | 400 | 403 | 404 | 409 | 410; body: Record<string, unknown> }> {
  const cryptoRes = verifyTicketToken(params.qrToken, deps.config.ed25519PublicKey);
  if (!cryptoRes.valid) {
    return {
      status: 400,
      body: {
        ok: false,
        resultado: cryptoRes.reason === 'EXPIRADO' ? 'EXPIRADO' : 'FIRMA_INVALIDA',
        message:
          cryptoRes.reason === 'EXPIRADO'
            ? 'El boleto ha expirado'
            : 'Código QR inválido o adulterado (firma Ed25519 rechazada)',
      },
    };
  }

  const payload = cryptoRes.payload;
  if (params.expectedHorarioId && payload.hid !== params.expectedHorarioId) {
    return {
      status: 400,
      body: {
        ok: false,
        resultado: 'HORARIO_INCORRECTO',
        message: `El boleto pertenece al horario #${payload.hid}, no al #${params.expectedHorarioId}`,
      },
    };
  }

  const hCheck = await loadHorarioOwnership(deps, payload.hid);
  if (!hCheck) {
    return { status: 404, body: { ok: false, resultado: 'NO_ENCONTRADO', message: 'Horario no encontrado' } };
  }
  if (!canOperateHorario(params.conductor, hCheck)) {
    return {
      status: 403,
      body: { ok: false, resultado: 'FIRMA_INVALIDA', message: 'No puedes validar boletos de otro viaje/cooperativa' },
    };
  }

  const condCedula = params.conductor.cedula || params.conductor.username;

  return deps.db.transaction(async (tx) => {
    const lockedRes = await tx.execute(sql`
      SELECT id, jti, estado, asientos_json, abordado_at, usuario_cedula
      FROM boletos
      WHERE jti = ${payload.jti}
      FOR UPDATE
    `);
    const boleto = extractRows<Record<string, unknown>>(lockedRes)[0];

    if (!boleto) {
      return {
        status: 404 as const,
        body: { ok: false, resultado: 'NO_ENCONTRADO', message: 'Boleto no registrado en el sistema' },
      };
    }

    if (boleto.estado === 'CANCELADO') {
      await tx.insert(schema.abordajeLogs).values({
        boletoId: Number(boleto.id),
        horarioId: payload.hid,
        conductorCedula: condCedula,
        resultado: 'BOLETO_CANCELADO',
        modo: params.modo,
        detalle: 'Intento de abordar con boleto cancelado/reembolsado',
        scannedAt: params.scannedAt,
      });
      return {
        status: 410 as const,
        body: {
          ok: false,
          resultado: 'BOLETO_CANCELADO',
          message: 'BOLETO CANCELADO: Este pasaje fue anulado y no es válido para abordar',
          boletoId: Number(boleto.id),
          pasajero: payload.nom,
        },
      };
    }

    if (boleto.estado === 'ABORDADO') {
      await tx.insert(schema.abordajeLogs).values({
        boletoId: Number(boleto.id),
        horarioId: payload.hid,
        conductorCedula: condCedula,
        resultado: 'YA_ABORDADO',
        modo: params.modo,
        detalle: 'Reutilización detectada',
        scannedAt: params.scannedAt,
      });
      return {
        status: 409 as const,
        body: {
          ok: false,
          resultado: 'YA_ABORDADO',
          message: `Boleto YA UTILIZADO el ${new Date(String(boleto.abordado_at)).toLocaleString()}`,
          boletoId: Number(boleto.id),
          pasajero: payload.nom,
          asientos: payload.s,
        },
      };
    }

    await tx
      .update(schema.boletos)
      .set({
        estado: 'ABORDADO',
        abordadoAt: params.scannedAt,
        abordadoPor: condCedula,
      })
      .where(eq(schema.boletos.id, Number(boleto.id)));

    await tx
      .update(schema.asientosHorario)
      .set({ estado: 'ABORDADO' })
      .where(eq(schema.asientosHorario.boletoId, Number(boleto.id)));

    await tx.insert(schema.abordajeLogs).values({
      boletoId: Number(boleto.id),
      horarioId: payload.hid,
      conductorCedula: condCedula,
      resultado: 'VALIDO',
      modo: params.modo,
      detalle: `Asientos: ${payload.s.join(', ')}`,
      scannedAt: params.scannedAt,
    });

    await deps.realtime.publish({
      horarioId: payload.hid,
      tipo: 'BOARDED',
      asientos: payload.s,
      timestamp: new Date().toISOString(),
    });

    return {
      status: 200 as const,
      body: {
        ok: true,
        resultado: 'VALIDO',
        message: `Abordaje confirmado: ${payload.nom}`,
        boletoId: Number(boleto.id),
        pasajero: payload.nom,
        cedula: payload.ced,
        asientos: payload.s,
        ruta: `${payload.ori} - ${payload.dst}`,
      },
    };
  });
}

async function loadHorarioOwnership(deps: AppDeps, horarioId: number) {
  const res = await deps.db.execute(sql`
    SELECT h.id, h.conductor_cedula AS "conductorCedula", rf.cooperativa_ruc AS "cooperativaRuc"
    FROM horarios h
    JOIN rutas_finales rf ON rf.id = h.ruta_final_id
    WHERE h.id = ${horarioId}
    LIMIT 1
  `);
  return extractRows<{ id: number; conductorCedula: string | null; cooperativaRuc: string }>(res)[0] || null;
}

function canOperateHorario(
  user: { role: string; cedula: string | null; username: string; cooperativaRuc: string | null },
  horario: { conductorCedula: string | null; cooperativaRuc: string }
): boolean {
  if (user.role === 'ADMIN') return true;
  if (user.role === 'COOPERATIVA') return user.cooperativaRuc === horario.cooperativaRuc;
  if (user.role === 'CONDUCTOR') return horario.conductorCedula === (user.cedula || user.username);
  return false;
}

function canAccessTicket(
  user: { id: string; role: string; cooperativaRuc: string | null },
  ownerUserId: string,
  cooperativaRuc: string
): boolean {
  if (user.role === 'ADMIN') return true;
  if (user.id === ownerUserId) return true;
  if (user.role === 'COOPERATIVA' && user.cooperativaRuc === cooperativaRuc) return true;
  return false;
}

async function loadFullTicket(deps: AppDeps, boletoId: number) {
  const res = await deps.db.execute(sql`
    SELECT
      b.*,
      u.name AS "pasajeroNombre",
      u.email AS "pasajeroCorreo",
      h.hora_salida AS "horaSalida",
      coop.ruc AS "cooperativaRuc",
      coop.nombre AS "cooperativaNombre",
      co.nombre AS origen,
      cd.nombre AS destino,
      uni.placa AS "unidadPlaca"
    FROM boletos b
    JOIN "user" u ON u.id = b.usuario_id
    JOIN horarios h ON h.id = b.horario_id
    JOIN rutas_finales rf ON rf.id = h.ruta_final_id
    JOIN cooperativas coop ON coop.ruc = rf.cooperativa_ruc
    JOIN rutas_generales rg ON rg.id = rf.ruta_general_id
    JOIN ciudades co ON co.id = rg.origen_id
    JOIN ciudades cd ON cd.id = rg.destino_id
    JOIN unidades uni ON uni.id = h.unidad_id
    WHERE b.id = ${boletoId}
    LIMIT 1
  `);
  const row = extractRows<Record<string, unknown>>(res)[0];
  if (!row) return null;

  const pdfInput: TicketPdfInput = {
    idBoleto: Number(row.id),
    jti: String(row.jti),
    cooperativaNombre: String(row.cooperativaNombre),
    cooperativaRuc: String(row.cooperativaRuc),
    pasajeroNombre: String(row.pasajeroNombre),
    pasajeroCedula: String(row.usuario_cedula),
    pasajeroCorreo: String(row.pasajeroCorreo),
    origen: String(row.origen),
    destino: String(row.destino),
    fechaViaje: String(row.fecha_viaje),
    horaSalida: String(row.horaSalida),
    unidadPlaca: String(row.unidadPlaca),
    asientos: JSON.parse(String(row.asientos_json || '[]')) as number[],
    monto: Number(row.monto),
    estado: String(row.estado),
    fechaCompra: new Date(String(row.fecha_compra)).toISOString(),
    qrToken: String(row.qr_token),
  };

  return {
    usuarioId: String(row.usuario_id),
    cooperativaRuc: String(row.cooperativaRuc),
    pdfInput,
  };
}

function requireVerifiedEmail(u: { role: string; emailVerified: boolean }) {
  if (u.role === 'USUARIO' && !u.emailVerified) {
    return {
      message: 'Verifica tu correo electrónico para reservar y comprar boletos. Revisa tu bandeja o solicita un nuevo enlace.',
      code: 'EMAIL_NOT_VERIFIED',
    };
  }
  return null;
}

function formatBoletoResponse(
  b: typeof schema.boletos.$inferSelect,
  rutaInfo: string | null,
  horaSalida?: string,
  cooperativaNombre?: string
) {
  return {
    idBoleto: b.id,
    jti: b.jti,
    usuarioCedula: b.usuarioCedula,
    horarioId: b.horarioId,
    rutaInfo,
    horaSalida,
    cooperativaNombre,
    fechaViaje: b.fechaViaje,
    fechaCompra: b.fechaCompra,
    cantidadAsientos: b.cantidadAsientos,
    asientos: JSON.parse(b.asientosJson) as number[],
    monto: b.monto,
    montoReembolso: b.montoReembolso ?? 0,
    estado: b.estado,
    activo: b.estado !== 'CANCELADO',
    qrToken: b.qrToken,
  };
}
