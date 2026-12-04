import { sql } from 'drizzle-orm';
import type { AppDatabase } from './pg';

const DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "user" (
    "id" text PRIMARY KEY,
    "name" text NOT NULL,
    "email" text NOT NULL UNIQUE,
    "email_verified" boolean NOT NULL DEFAULT false,
    "image" text,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now(),
    "username" text NOT NULL UNIQUE,
    "display_username" text,
    "role" text NOT NULL DEFAULT 'USUARIO',
    "banned" boolean NOT NULL DEFAULT false,
    "ban_reason" text,
    "ban_expires" timestamptz,
    "cooperativa_ruc" text,
    "cedula" text,
    "celular" text,
    "must_change_password" boolean NOT NULL DEFAULT false,
    "temporary_until" timestamptz
  )`,
  `CREATE TABLE IF NOT EXISTS "session" (
    "id" text PRIMARY KEY,
    "expires_at" timestamptz NOT NULL,
    "token" text NOT NULL UNIQUE,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now(),
    "ip_address" text,
    "user_agent" text,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "impersonated_by" text
  )`,
  `CREATE TABLE IF NOT EXISTS "account" (
    "id" text PRIMARY KEY,
    "account_id" text NOT NULL,
    "provider_id" text NOT NULL,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "access_token" text,
    "refresh_token" text,
    "id_token" text,
    "access_token_expires_at" timestamptz,
    "refresh_token_expires_at" timestamptz,
    "scope" text,
    "password" text,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "verification" (
    "id" text PRIMARY KEY,
    "identifier" text NOT NULL,
    "value" text NOT NULL,
    "expires_at" timestamptz NOT NULL,
    "created_at" timestamptz DEFAULT now(),
    "updated_at" timestamptz DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "cooperativas" (
    "ruc" text PRIMARY KEY,
    "nombre" text NOT NULL,
    "direccion" text NOT NULL,
    "telefono" text,
    "correo" text,
    "estado" text NOT NULL DEFAULT 'PENDIENTE',
    "activo" boolean NOT NULL DEFAULT true,
    "created_at" timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "ciudades" (
    "id" serial PRIMARY KEY,
    "nombre" text NOT NULL UNIQUE,
    "activo" boolean NOT NULL DEFAULT true
  )`,
  `CREATE TABLE IF NOT EXISTS "rutas_generales" (
    "id" serial PRIMARY KEY,
    "origen_id" integer NOT NULL REFERENCES "ciudades"("id"),
    "destino_id" integer NOT NULL REFERENCES "ciudades"("id"),
    "activo" boolean NOT NULL DEFAULT true,
    UNIQUE ("origen_id", "destino_id")
  )`,
  `CREATE TABLE IF NOT EXISTS "rutas_finales" (
    "id" serial PRIMARY KEY,
    "cooperativa_ruc" text NOT NULL REFERENCES "cooperativas"("ruc"),
    "ruta_general_id" integer NOT NULL REFERENCES "rutas_generales"("id"),
    "precio" double precision NOT NULL,
    "activo" boolean NOT NULL DEFAULT true
  )`,
  `CREATE TABLE IF NOT EXISTS "unidades" (
    "id" serial PRIMARY KEY,
    "cooperativa_ruc" text NOT NULL REFERENCES "cooperativas"("ruc"),
    "numero" integer NOT NULL,
    "placa" text NOT NULL,
    "marca" text,
    "modelo" text,
    "capacidad" integer NOT NULL,
    "activo" boolean NOT NULL DEFAULT true,
    UNIQUE ("cooperativa_ruc", "numero")
  )`,
  `CREATE TABLE IF NOT EXISTS "conductores" (
    "cedula" text PRIMARY KEY,
    "user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
    "cooperativa_ruc" text NOT NULL REFERENCES "cooperativas"("ruc"),
    "nombre" text NOT NULL,
    "celular" text,
    "ruta_asignada_id" integer REFERENCES "rutas_finales"("id") ON DELETE SET NULL,
    "unidad_asignada_id" integer REFERENCES "unidades"("id") ON DELETE SET NULL,
    "activo" boolean NOT NULL DEFAULT true
  )`,
  `CREATE TABLE IF NOT EXISTS "ayudantes" (
    "cedula" text PRIMARY KEY,
    "cooperativa_ruc" text NOT NULL REFERENCES "cooperativas"("ruc"),
    "nombres" text NOT NULL,
    "celular" text,
    "conductor_cedula" text REFERENCES "conductores"("cedula") ON DELETE SET NULL,
    "activo" boolean NOT NULL DEFAULT true
  )`,
  `CREATE TABLE IF NOT EXISTS "horarios" (
    "id" serial PRIMARY KEY,
    "ruta_final_id" integer NOT NULL REFERENCES "rutas_finales"("id"),
    "unidad_id" integer NOT NULL REFERENCES "unidades"("id"),
    "conductor_cedula" text REFERENCES "conductores"("cedula") ON DELETE SET NULL,
    "fecha" text NOT NULL,
    "hora_salida" text NOT NULL,
    "activo" boolean NOT NULL DEFAULT true
  )`,
  `CREATE TABLE IF NOT EXISTS "boletos" (
    "id" serial PRIMARY KEY,
    "jti" text NOT NULL UNIQUE,
    "usuario_id" text NOT NULL REFERENCES "user"("id"),
    "usuario_cedula" text NOT NULL,
    "horario_id" integer NOT NULL REFERENCES "horarios"("id"),
    "fecha_viaje" text NOT NULL,
    "fecha_compra" timestamptz NOT NULL DEFAULT now(),
    "cantidad_asientos" integer NOT NULL,
    "asientos_json" text NOT NULL,
    "monto" double precision NOT NULL,
    "monto_reembolso" double precision DEFAULT 0,
    "estado" text NOT NULL DEFAULT 'EMITIDO',
    "qr_token" text NOT NULL,
    "payment_ref" text NOT NULL,
    "idempotency_key" text UNIQUE,
    "abordado_at" timestamptz,
    "abordado_por" text
  )`,
  `CREATE TABLE IF NOT EXISTS "asientos_horario" (
    "id" serial PRIMARY KEY,
    "horario_id" integer NOT NULL REFERENCES "horarios"("id") ON DELETE CASCADE,
    "numero_asiento" integer NOT NULL,
    "estado" text NOT NULL DEFAULT 'DISPONIBLE',
    "boleto_id" integer REFERENCES "boletos"("id") ON DELETE SET NULL,
    UNIQUE ("horario_id", "numero_asiento")
  )`,
  `CREATE TABLE IF NOT EXISTS "abordaje_logs" (
    "id" serial PRIMARY KEY,
    "boleto_id" integer REFERENCES "boletos"("id") ON DELETE SET NULL,
    "horario_id" integer NOT NULL,
    "conductor_cedula" text NOT NULL,
    "resultado" text NOT NULL,
    "modo" text NOT NULL DEFAULT 'ONLINE',
    "detalle" text,
    "scanned_at" timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS "seat_locks" (
    "id" serial PRIMARY KEY,
    "horario_id" integer NOT NULL,
    "numero_asiento" integer NOT NULL,
    "holder_id" text NOT NULL,
    "expires_at" timestamptz NOT NULL,
    UNIQUE ("horario_id", "numero_asiento")
  )`,
  `CREATE TABLE IF NOT EXISTS "rate_limits" (
    "key" text PRIMARY KEY,
    "count" integer NOT NULL DEFAULT 1,
    "expires_at" timestamptz NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "email_outbox" (
    "id" serial PRIMARY KEY,
    "boleto_id" integer REFERENCES "boletos"("id") ON DELETE SET NULL,
    "cooperativa_ruc" text,
    "recipient_email" text NOT NULL,
    "recipient_name" text NOT NULL,
    "subject" text NOT NULL,
    "payload_json" text NOT NULL,
    "status" text NOT NULL DEFAULT 'PENDING',
    "attempts" integer NOT NULL DEFAULT 0,
    "max_attempts" integer NOT NULL DEFAULT 5,
    "last_error" text,
    "next_retry_at" timestamptz,
    "sent_at" timestamptz,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS "idx_email_outbox_pending_retry" ON "email_outbox" ("next_retry_at", "id") WHERE "status" = 'PENDING'`,
  `CREATE INDEX IF NOT EXISTS "idx_email_outbox_coop_created" ON "email_outbox" ("cooperativa_ruc", "created_at" DESC)`,
  `CREATE TABLE IF NOT EXISTS "cooperativa_accesos_correo" (
    "id" serial PRIMARY KEY,
    "cooperativa_ruc" text NOT NULL REFERENCES "cooperativas"("ruc") ON DELETE CASCADE,
    "email" text NOT NULL,
    "activo" boolean NOT NULL DEFAULT true,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    UNIQUE ("cooperativa_ruc", "email")
  )`,
  `CREATE INDEX IF NOT EXISTS "idx_abordaje_logs_boleto_id" ON "abordaje_logs" ("boleto_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_account_user_id" ON "account" ("user_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_asientos_horario_boleto_id" ON "asientos_horario" ("boleto_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_ayudantes_cooperativa_ruc" ON "ayudantes" ("cooperativa_ruc")`,
  `CREATE INDEX IF NOT EXISTS "idx_ayudantes_conductor_cedula" ON "ayudantes" ("conductor_cedula")`,
  `CREATE INDEX IF NOT EXISTS "idx_boletos_usuario_fecha" ON "boletos" ("usuario_id", "fecha_compra" DESC)`,
  `CREATE INDEX IF NOT EXISTS "idx_boletos_horario_estado" ON "boletos" ("horario_id", "estado")`,
  `CREATE INDEX IF NOT EXISTS "idx_conductores_cooperativa_ruc" ON "conductores" ("cooperativa_ruc")`,
  `CREATE INDEX IF NOT EXISTS "idx_conductores_user_id" ON "conductores" ("user_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_conductores_ruta_asignada_id" ON "conductores" ("ruta_asignada_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_conductores_unidad_asignada_id" ON "conductores" ("unidad_asignada_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_email_outbox_boleto_id" ON "email_outbox" ("boleto_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_horarios_ruta_fecha_hora" ON "horarios" ("ruta_final_id", "fecha", "hora_salida")`,
  `CREATE INDEX IF NOT EXISTS "idx_horarios_unidad_fecha" ON "horarios" ("unidad_id", "fecha")`,
  `CREATE INDEX IF NOT EXISTS "idx_horarios_conductor_fecha" ON "horarios" ("conductor_cedula", "fecha")`,
  `CREATE INDEX IF NOT EXISTS "idx_rutas_finales_coop_activo" ON "rutas_finales" ("cooperativa_ruc", "activo")`,
  `CREATE INDEX IF NOT EXISTS "idx_rutas_finales_general_activo" ON "rutas_finales" ("ruta_general_id", "activo")`,
  `CREATE INDEX IF NOT EXISTS "idx_rutas_generales_destino_id" ON "rutas_generales" ("destino_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_session_user_id" ON "session" ("user_id")`,
  `CREATE INDEX IF NOT EXISTS "idx_horarios_fecha_hora_activos" ON "horarios" ("fecha", "hora_salida") WHERE "activo" = true`,
  `CREATE INDEX IF NOT EXISTS "idx_boletos_fecha_compra_activos" ON "boletos" ("fecha_compra" DESC) WHERE "estado" <> 'CANCELADO'`,
  `CREATE INDEX IF NOT EXISTS "idx_boletos_fecha_viaje_activos" ON "boletos" ("fecha_viaje") WHERE "estado" <> 'CANCELADO'`,
  `CREATE INDEX IF NOT EXISTS "idx_rate_limits_expires_at" ON "rate_limits" ("expires_at")`,
  `CREATE INDEX IF NOT EXISTS "idx_seat_locks_expires_at" ON "seat_locks" ("expires_at")`,
  `CREATE INDEX IF NOT EXISTS "idx_session_expires_at" ON "session" ("expires_at")`,
  `CREATE INDEX IF NOT EXISTS "idx_verification_expires_at" ON "verification" ("expires_at")`,
  `CREATE INDEX IF NOT EXISTS "idx_user_role_activos" ON "user" ("role") WHERE "banned" = false`,
  `CREATE INDEX IF NOT EXISTS "idx_abordaje_logs_horario_scanned" ON "abordaje_logs" ("horario_id", "scanned_at" DESC)`,
];

export async function ensureSchema(db: AppDatabase): Promise<void> {
  for (const statement of DDL_STATEMENTS) {
    await db.execute(sql.raw(statement));
  }
}
