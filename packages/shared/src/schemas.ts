import { DocumentoIdentidadSchema } from './cedula';
import { z } from 'zod';

export const RoleEnum = z.enum(['ADMIN', 'COOPERATIVA', 'CONDUCTOR', 'USUARIO']);
export type Role = z.infer<typeof RoleEnum>;

export const EstadoCooperativaEnum = z.enum(['PENDIENTE', 'APROBADA', 'RECHAZADA']);
export type EstadoCooperativa = z.infer<typeof EstadoCooperativaEnum>;

export const EstadoAsientoEnum = z.enum(['DISPONIBLE', 'RESERVADO', 'OCUPADO', 'ABORDADO']);
export type EstadoAsiento = z.infer<typeof EstadoAsientoEnum>;

export const EstadoBoletoEnum = z.enum(['EMITIDO', 'ABORDADO', 'CANCELADO']);
export type EstadoBoleto = z.infer<typeof EstadoBoletoEnum>;

export const ResultadoAbordajeEnum = z.enum([
  'VALIDO',
  'YA_ABORDADO',
  'BOLETO_CANCELADO',
  'FIRMA_INVALIDA',
  'HORARIO_INCORRECTO',
  'EXPIRADO',
  'NO_ENCONTRADO',
]);
export type ResultadoAbordaje = z.infer<typeof ResultadoAbordajeEnum>;

export const RegisterPasajeroSchema = z.object({
  cedula: DocumentoIdentidadSchema,
  nombres: z.string().trim().min(2, 'Nombre requerido').max(100),
  email: z.string().trim().email('Correo inválido'),
  celular: z.string().trim().max(20).optional().nullable(),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(72),
});

export const LoginSchema = z.object({
  username: z.string().trim().min(1, 'Usuario / RUC / Cédula requerido'),
  password: z.string().min(1, 'Contraseña requerida'),
});

export const CambiarClaveInicialSchema = z.object({
  claveActual: z.string().min(1),
  nuevaClave: z.string().min(12, 'Mínimo 12 caracteres').max(72),
});

export const CooperativaCreateSchema = z.object({
  ruc: z.string().trim().min(10).max(20),
  nombre: z.string().trim().min(2).max(100),
  direccion: z.string().trim().min(2).max(150),
  correo: z.string().trim().email().optional().nullable(),
  telefono: z.string().trim().max(20).optional().nullable(),
  clave: z.string().min(8).max(72),
});

export const CooperativaUpdateSchema = z.object({
  nombre: z.string().trim().min(2).max(100).optional(),
  direccion: z.string().trim().min(2).max(150).optional(),
  correo: z.string().trim().email().optional().nullable(),
  telefono: z.string().trim().max(20).optional().nullable(),
  clave: z.string().min(8).max(72).optional(),
});

export const CiudadCreateSchema = z.object({
  nombre: z.string().trim().min(2).max(60),
  latitud: z.number().min(-90).max(90).optional().nullable(),
  longitud: z.number().min(-180).max(180).optional().nullable(),
});

export const CiudadUpdateSchema = z.object({
  nombre: z.string().trim().min(2).max(60).optional(),
  latitud: z.number().min(-90).max(90).optional().nullable(),
  longitud: z.number().min(-180).max(180).optional().nullable(),
});

export const RutaGeneralCreateSchema = z.object({
  origenId: z.number().int().positive(),
  destinoId: z.number().int().positive(),
}).refine((d) => d.origenId !== d.destinoId, {
  message: 'El origen y el destino no pueden ser iguales',
});

const PrecioTarifaSchema = z
  .number({ message: 'Ingresa una tarifa numérica válida' })
  .positive('El precio debe ser mayor a 0')
  .max(1000, 'La tarifa máxima permitida es $1000.00')
  .transform((v) => Math.round(v * 100) / 100);

export const RutaFinalCreateSchema = z.object({
  rutaGeneralId: z.number().int().positive(),
  precio: PrecioTarifaSchema,
});

export const RutaFinalUpdateSchema = z.object({
  precio: PrecioTarifaSchema,
});

export const UnidadCreateSchema = z.object({
  numero: z.number().int().positive(),
  placa: z.string().trim().min(5).max(15),
  marca: z.string().trim().max(60).optional().nullable(),
  modelo: z.string().trim().max(60).optional().nullable(),
  capacidad: z.number().int().min(4).max(80),
});

export const UnidadUpdateSchema = UnidadCreateSchema.partial();

export const ConductorCreateSchema = z.object({
  cedula: DocumentoIdentidadSchema,
  nombre: z.string().trim().min(2).max(100),
  celular: z.string().trim().max(20).optional().nullable(),
  rutaAsignadaId: z.number().int().positive().optional().nullable(),
  unidadAsignadaId: z.number().int().positive().optional().nullable(),
});

export const ConductorUpdateSchema = z.object({
  nombre: z.string().trim().min(2).max(100).optional(),
  celular: z.string().trim().max(20).optional().nullable(),
  rutaAsignadaId: z.number().int().positive().optional().nullable(),
  unidadAsignadaId: z.number().int().positive().optional().nullable(),
});

export const AyudanteCreateSchema = z.object({
  cedula: DocumentoIdentidadSchema,
  nombres: z.string().trim().min(2).max(100),
  celular: z.string().trim().max(20).optional().nullable(),
  conductorCedula: z.string().trim().optional().nullable(),
});

export const AyudanteUpdateSchema = AyudanteCreateSchema.omit({ cedula: true }).partial();

export const SalidaTramoSchema = z.object({
  horaSalida: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Formato HH:mm'),
  rutaFinalId: z.number().int().positive().optional(),
});

export const HorarioCreateSchema = z
  .object({
    rutaFinalId: z.number().int().positive(),
    unidadId: z.number().int().positive(),
    conductorCedula: z.string().trim().min(10).max(15),
    fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD'),
    horaSalida: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Formato HH:mm').optional(),
    salidasDia: z.array(SalidaTramoSchema).min(1).max(12).optional(),
    isRecurrente: z.boolean().optional().default(false),
    fechaFin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    diasSemana: z.array(z.number().int().min(1).max(7)).optional(),
  })
  .superRefine((d, ctx) => {
    if (!d.horaSalida && (!d.salidasDia || d.salidasDia.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Debes indicar al menos una hora de salida',
        path: ['horaSalida'],
      });
    }
    if (d.salidasDia && d.salidasDia.length > 0) {
      const seen = new Set<string>();
      for (const s of d.salidasDia) {
        const hhmm = s.horaSalida.slice(0, 5);
        if (seen.has(hhmm)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Hora de salida repetida en el mismo día: ${hhmm}`,
            path: ['salidasDia'],
          });
          break;
        }
        seen.add(hhmm);
      }
    }
    if (d.isRecurrente) {
      if (!d.fechaFin) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'fechaFin es requerida para horarios recurrentes',
          path: ['fechaFin'],
        });
      } else if (d.fechaFin < d.fecha) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'fechaFin no puede ser menor que fecha inicial',
          path: ['fechaFin'],
        });
      }
      if (!d.diasSemana || d.diasSemana.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Selecciona al menos un día de la semana',
          path: ['diasSemana'],
        });
      }
    }
  });

export const MAX_SEATS_PER_BOOKING = 4;

const AsientosNumerosSchema = z
  .array(z.number().int().positive())
  .min(1, 'Selecciona al menos un asiento')
  .max(MAX_SEATS_PER_BOOKING, `Máximo ${MAX_SEATS_PER_BOOKING} asientos por reserva`)
  .refine((arr) => new Set(arr).size === arr.length, 'No puedes repetir números de asiento');

export const ReservaAsientosSchema = z.object({
  horarioId: z.number().int().positive(),
  asientosNumeros: AsientosNumerosSchema,
});

export const ContextoCompraSchema = z.object({
  zonaHoraria: z.string().trim().max(64).optional(),
  latitud: z.number().min(-90).max(90).optional(),
  longitud: z.number().min(-180).max(180).optional(),
});

export const BoletoCreateSchema = z.object({
  horarioId: z.number().int().positive(),
  asientosNumeros: AsientosNumerosSchema,
  idempotencyKey: z.string().trim().min(8).max(80).optional(),
  contexto: ContextoCompraSchema.optional(),
});

const FechaIsoSchema = z
  .string()
  .max(40)
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Fecha inválida');

export const AbordajeVerificarSchema = z.object({
  qrToken: z.string().trim().min(10).max(4096),
  horarioId: z.number().int().positive().optional(),
  modo: z.enum(['ONLINE', 'OFFLINE_SYNC']).optional().default('ONLINE'),
  scannedAt: FechaIsoSchema.optional(),
});

export const AbordajeSincronizarSchema = z.object({
  eventos: z
    .array(
      z.object({
        qrToken: z.string().trim().min(10).max(4096),
        horarioId: z.number().int().positive(),
        scannedAt: FechaIsoSchema,
      })
    )
    .max(500, 'Máximo 500 eventos por sincronización'),
});

export type RegisterPasajeroInput = z.infer<typeof RegisterPasajeroSchema>;
export type HorarioCreateInput = z.infer<typeof HorarioCreateSchema>;
export type BoletoCreateInput = z.infer<typeof BoletoCreateSchema>;
