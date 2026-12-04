import {
  pgTable,
  text,
  boolean,
  integer,
  doublePrecision,
  timestamp,
  serial,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

// ==========================================
// TABLAS BETTER AUTH + EXTENSIONES GOBUSS
// ==========================================
export const user = pgTable(
  'user',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: text('image'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    // Plugin username
    username: text('username').notNull().unique(),
    displayUsername: text('display_username'),
    // Plugin admin + roles GoBuss
    role: text('role').notNull().default('USUARIO'), // ADMIN | COOPERATIVA | CONDUCTOR | USUARIO
    banned: boolean('banned').notNull().default(false),
    banReason: text('ban_reason'),
    banExpires: timestamp('ban_expires', { withTimezone: true }),
    // Extensiones dominio
    cooperativaRuc: text('cooperativa_ruc'),
    cedula: text('cedula'),
    celular: text('celular'),
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    temporaryUntil: timestamp('temporary_until', { withTimezone: true }),
  },
  (t) => [index('idx_user_role').on(t.role)]
);

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  impersonatedBy: text('impersonated_by'),
});

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

// ==========================================
// TABLAS OPERATIVAS GOBUSS
// ==========================================
export const cooperativas = pgTable('cooperativas', {
  ruc: text('ruc').primaryKey(),
  nombre: text('nombre').notNull(),
  direccion: text('direccion').notNull(),
  telefono: text('telefono'),
  correo: text('correo'),
  estado: text('estado').notNull().default('PENDIENTE'), // PENDIENTE | APROBADA | RECHAZADA
  activo: boolean('activo').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const ciudades = pgTable('ciudades', {
  id: serial('id').primaryKey(),
  nombre: text('nombre').notNull().unique(),
  latitud: doublePrecision('latitud'),
  longitud: doublePrecision('longitud'),
  activo: boolean('activo').notNull().default(true),
});

export const rutasGenerales = pgTable(
  'rutas_generales',
  {
    id: serial('id').primaryKey(),
    origenId: integer('origen_id')
      .notNull()
      .references(() => ciudades.id),
    destinoId: integer('destino_id')
      .notNull()
      .references(() => ciudades.id),
    activo: boolean('activo').notNull().default(true),
  },
  (t) => [uniqueIndex('uk_ruta_general_origen_destino').on(t.origenId, t.destinoId)]
);

export const rutasFinales = pgTable(
  'rutas_finales',
  {
    id: serial('id').primaryKey(),
    cooperativaRuc: text('cooperativa_ruc')
      .notNull()
      .references(() => cooperativas.ruc),
    rutaGeneralId: integer('ruta_general_id')
      .notNull()
      .references(() => rutasGenerales.id),
    precio: doublePrecision('precio').notNull(),
    activo: boolean('activo').notNull().default(true),
  },
  (t) => [index('idx_rf_general_activo').on(t.rutaGeneralId, t.activo)]
);

export const unidades = pgTable(
  'unidades',
  {
    id: serial('id').primaryKey(),
    cooperativaRuc: text('cooperativa_ruc')
      .notNull()
      .references(() => cooperativas.ruc),
    numero: integer('numero').notNull(),
    placa: text('placa').notNull(),
    marca: text('marca'),
    modelo: text('modelo'),
    capacidad: integer('capacidad').notNull(),
    activo: boolean('activo').notNull().default(true),
  },
  (t) => [uniqueIndex('uk_unidad_coop_num').on(t.cooperativaRuc, t.numero)]
);

export const conductores = pgTable('conductores', {
  cedula: text('cedula').primaryKey(),
  userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
  cooperativaRuc: text('cooperativa_ruc')
    .notNull()
    .references(() => cooperativas.ruc),
  nombre: text('nombre').notNull(),
  celular: text('celular'),
  rutaAsignadaId: integer('ruta_asignada_id').references(() => rutasFinales.id, { onDelete: 'set null' }),
  unidadAsignadaId: integer('unidad_asignada_id').references(() => unidades.id, { onDelete: 'set null' }),
  activo: boolean('activo').notNull().default(true),
});

export const ayudantes = pgTable('ayudantes', {
  cedula: text('cedula').primaryKey(),
  cooperativaRuc: text('cooperativa_ruc')
    .notNull()
    .references(() => cooperativas.ruc),
  nombres: text('nombres').notNull(),
  celular: text('celular'),
  conductorCedula: text('conductor_cedula').references(() => conductores.cedula, { onDelete: 'set null' }),
  activo: boolean('activo').notNull().default(true),
});

export const horarios = pgTable(
  'horarios',
  {
    id: serial('id').primaryKey(),
    rutaFinalId: integer('ruta_final_id')
      .notNull()
      .references(() => rutasFinales.id),
    unidadId: integer('unidad_id')
      .notNull()
      .references(() => unidades.id),
    conductorCedula: text('conductor_cedula').references(() => conductores.cedula, { onDelete: 'set null' }),
    fecha: text('fecha').notNull(), // YYYY-MM-DD
    horaSalida: text('hora_salida').notNull(), // HH:mm
    activo: boolean('activo').notNull().default(true),
  },
  (t) => [index('idx_horario_fecha_ruta').on(t.fecha, t.rutaFinalId)]
);

export const boletos = pgTable(
  'boletos',
  {
    id: serial('id').primaryKey(),
    jti: text('jti').notNull().unique(),
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => user.id),
    usuarioCedula: text('usuario_cedula').notNull(),
    horarioId: integer('horario_id')
      .notNull()
      .references(() => horarios.id),
    fechaViaje: text('fecha_viaje').notNull(),
    fechaCompra: timestamp('fecha_compra', { withTimezone: true }).notNull().defaultNow(),
    cantidadAsientos: integer('cantidad_asientos').notNull(),
    asientosJson: text('asientos_json').notNull(), // JSON array de números de asiento
    monto: doublePrecision('monto').notNull(),
    montoReembolso: doublePrecision('monto_reembolso').default(0),
    estado: text('estado').notNull().default('EMITIDO'), // EMITIDO | ABORDADO | CANCELADO
    qrToken: text('qr_token').notNull(),
    paymentRef: text('payment_ref').notNull(),
    idempotencyKey: text('idempotency_key').unique(),
    abordadoAt: timestamp('abordado_at', { withTimezone: true }),
    abordadoPor: text('abordado_por'),
  },
  (t) => [index('idx_boleto_usuario').on(t.usuarioCedula), index('idx_boleto_horario').on(t.horarioId)]
);

export const asientosHorario = pgTable(
  'asientos_horario',
  {
    id: serial('id').primaryKey(),
    horarioId: integer('horario_id')
      .notNull()
      .references(() => horarios.id, { onDelete: 'cascade' }),
    numeroAsiento: integer('numero_asiento').notNull(),
    estado: text('estado').notNull().default('DISPONIBLE'), // DISPONIBLE | OCUPADO | ABORDADO
    boletoId: integer('boleto_id').references(() => boletos.id, { onDelete: 'set null' }),
  },
  (t) => [uniqueIndex('uk_asiento_horario_num').on(t.horarioId, t.numeroAsiento)]
);

export const abordajeLogs = pgTable('abordaje_logs', {
  id: serial('id').primaryKey(),
  boletoId: integer('boleto_id').references(() => boletos.id, { onDelete: 'set null' }),
  horarioId: integer('horario_id').notNull(),
  conductorCedula: text('conductor_cedula').notNull(),
  resultado: text('resultado').notNull(),
  modo: text('modo').notNull().default('ONLINE'), // ONLINE | OFFLINE_SYNC
  detalle: text('detalle'),
  scannedAt: timestamp('scanned_at', { withTimezone: true }).notNull().defaultNow(),
});

export const seatLocks = pgTable(
  'seat_locks',
  {
    id: serial('id').primaryKey(),
    horarioId: integer('horario_id').notNull(),
    numeroAsiento: integer('numero_asiento').notNull(),
    holderId: text('holder_id').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('uk_seat_lock_horario_num').on(t.horarioId, t.numeroAsiento),
    index('idx_seat_lock_expires').on(t.expiresAt),
  ]
);

export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(1),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const emailOutbox = pgTable(
  'email_outbox',
  {
    id: serial('id').primaryKey(),
    boletoId: integer('boleto_id').references(() => boletos.id, { onDelete: 'set null' }),
    cooperativaRuc: text('cooperativa_ruc'),
    recipientEmail: text('recipient_email').notNull(),
    recipientName: text('recipient_name').notNull(),
    subject: text('subject').notNull(),
    payloadJson: text('payload_json').notNull(),
    status: text('status').notNull().default('PENDING'), // PENDING | SENT | FAILED | SKIPPED
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    lastError: text('last_error'),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_email_outbox_coop_created').on(t.cooperativaRuc, t.createdAt)]
);

export const cooperativaAccesosCorreo = pgTable(
  'cooperativa_accesos_correo',
  {
    id: serial('id').primaryKey(),
    cooperativaRuc: text('cooperativa_ruc')
      .notNull()
      .references(() => cooperativas.ruc, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    activo: boolean('activo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_coop_acceso_correo').on(t.cooperativaRuc, t.email)]
);

export const comprasGeoAuditoria = pgTable(
  'compras_geo_auditoria',
  {
    id: serial('id').primaryKey(),
    boletoId: integer('boleto_id').references(() => boletos.id, { onDelete: 'set null' }),
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    pais: text('pais'),
    region: text('region'),
    ciudad: text('ciudad'),
    asn: integer('asn'),
    proveedorRed: text('proveedor_red'),
    zonaHorariaIp: text('zona_horaria_ip'),
    zonaHorariaCliente: text('zona_horaria_cliente'),
    ipLatitud: doublePrecision('ip_latitud'),
    ipLongitud: doublePrecision('ip_longitud'),
    gpsLatitud: doublePrecision('gps_latitud'),
    gpsLongitud: doublePrecision('gps_longitud'),
    distanciaGpsIpKm: integer('distancia_gps_ip_km'),
    riesgoPuntaje: integer('riesgo_puntaje').notNull().default(0),
    riesgoNivel: text('riesgo_nivel').notNull().default('BAJO'),
    senalesJson: text('senales_json').notNull().default('[]'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_geo_aud_usuario_created').on(t.usuarioId, t.createdAt),
    index('idx_geo_aud_boleto_id').on(t.boletoId),
    index('idx_geo_aud_created').on(t.createdAt),
  ]
);
