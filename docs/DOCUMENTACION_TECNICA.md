# Documentación Técnica — GoBuss v2

Referencia técnica del monorepo **GoBuss v2** (`apps/api` y `apps/web`) para desarrollo local, estructura de base de datos, contratos API y despliegue en Cloudflare Workers.

---

## 1. Estructura del Monorepo

```text
GoBussV2/
├── apps/
│   ├── api/                 # Backend Hono + Drizzle ORM + Better Auth + PDF/QR
│   │   ├── src/
│   │   │   ├── auth/        # Configuración de Better Auth y adaptador Drizzle
│   │   │   ├── db/          # Esquema (17 tablas), ensure-schema y seed-qa
│   │   │   ├── middleware/  # Guardias RBAC, tenant isolation y rate limit
│   │   │   ├── routes/      # Módulos REST + SSE por dominio
│   │   │   ├── services/    # Ed25519, locks, PDF (worker/typst), wallet, email
│   │   │   ├── app.ts       # Ensamblaje de la aplicación Hono
│   │   │   ├── index.ts     # Entrypoint Bun / Docker / PGlite
│   │   │   └── worker.ts    # Entrypoint Cloudflare Workers
│   │   └── src/__tests__/   # Pruebas E2E y adaptadores serverless
│   └── web/                 # Frontend React 19 + Vite + Tailwind + PWA
│       ├── public/          # Assets estáticos (hero-ecuador.jpg, _headers, sw.js)
│       ├── src/
│       │   ├── layouts/     # MainLayout con sidebar buscable y banner demo
│       │   ├── pages/       # Landing es-EC, Dashboard KPIs/Recharts, Login, módulos
│       │   ├── services/    # Cliente API fetch tipado
│       │   └── utils/       # Formateadores Intl (es-EC, USD, duración)
│       └── wrangler.example.jsonc
├── docs/                    # Propuesta, Arquitectura, Seguridad y Docs Técnicas
├── .env.example             # Plantilla segura sin secretos reales
└── package.json             # Scripts del workspace Bun
```

---

## 2. Esquema Relacional (17 Tablas en PostgreSQL / Drizzle)

Definido en `apps/api/src/db/schema.ts`:

- **Autenticación (Better Auth — 4 tablas):** `user`, `session`, `account`, `verification`.
- **Dominio B2B2C y Transporte (11 tablas):**
  - `cooperativas` — Operadoras aliadas multi-inquilino.
  - `ciudades` — Catálogo geográfico (ej. Quito, Guayaquil, Cuenca, Ambato, Baños, Loja).
  - `rutas_generales` — Corredores origen-destino compartidos.
  - `rutas_finales` — Segmentos, duración estimada y tarifa base por cooperativa.
  - `unidades` — Flota de buses (número de disco, placa, marca, modelo, capacidad).
  - `conductores`, `ayudantes` — Personal operativo por cooperativa.
  - `horarios` — Salidas programadas (`fecha`, `horaSalida`, `precio`, `tipoServicio`, vínculo a unidad y ruta).
  - `asientos_horario` — Inventario por asiento e índice único `(horario_id, numero_asiento)`.
  - `boletos` — Compras confirmadas, monto, estado y código QR firmado `GB1`.
  - `abordaje_logs` — Registro de validaciones online y sincronizadas desde PWA offline.
- **Coordinación Serverless (2 tablas):**
  - `seat_locks` — Reservas temporales de 15 minutos (`expiraEn`).
  - `rate_limits` — Ventanas de control de tráfico por IP/ruta en el edge.

---

## 3. Endpoints Principales (`/api`)

| Método | Ruta | Acceso | Descripción |
|---|---|---|---|
| `GET` | `/api/health` | Público | Estado de la base de datos (`connected` / `unreachable`), `storageBackend` (`hyperdrive-postgres` / `redis` / `memory`) y `publicKeyHex` Ed25519 |
| `GET` | `/api/cooperativas/publicas` | Público | Listado público de cooperativas aliadas (`nombre`, `direccion`) |
| `GET` | `/api/rutas/ciudades` | Público | Ciudades disponibles para origen y destino |
| `GET` | `/api/horarios/search` | Público | Salidas filtradas por `fecha`, `origenId`, `destinoId` con `horaLlegada`, `duracionMinutos`, `tipoServicio`, `unidad` y `asientosDisponibles` |
| `GET` | `/api/horarios/:id/asientos` | Público | Mapa de asientos y bloqueos vigentes |
| `GET` | `/api/horarios/:id/stream` | Público | Stream SSE de actualización de asientos |
| `POST` | `/api/horarios/:id/lock` | Autenticado | Reserva temporal de asientos (15 min) |
| `POST` | `/api/boletos` | Autenticado | Compra atómica y emisión de código QR `GB1` |
| `GET` | `/api/boletos/:id/pdf` | Autenticado | Descarga del boleto PDF |
| `GET` | `/api/admin/dashboard` | `ADMIN` / `COOPERATIVA` | KPIs, variación semanal, ventas 7 días (`ventasPorDia`), ocupación por ruta (`ocupacionPorRuta`) y próximas salidas |
| `POST` | `/api/auth/*` | Público / Sesión | Endpoints de Better Auth (`sign-in/username`, `sign-up`, `sign-out`) |

---

## 4. Variables de Entorno y Secretos

Usa `.env.example` como base local (`.env` está excluido en `.gitignore`):

- **Base de datos local / remota:** `DATABASE_URL` (`pglite://...` para desarrollo sin dependencias externas, o PostgreSQL para staging/migración).
- **Seguridad y firma:** `BETTER_AUTH_SECRET`, `ED25519_PRIVATE_KEY`, `ED25519_PUBLIC_KEY`.
- **Correo transaccional:** `BREVO_API_KEY`, `BREVO_SENDER_EMAIL=info@gobussec.com`, `BREVO_SENDER_NAME=GoBuss Ecuador`.
- **Semilla QA (`seed-qa.ts`):** `SEED_ADMIN_PASSWORD`, `SEED_COOP_PASSWORD`, `SEED_COOP_SUR_PASSWORD`, `SEED_USER_PASSWORD`, `SEED_DRIVER_PASSWORD` (obligatorias si la base no es `pglite://`).

En Cloudflare Workers, estas variables se configuran con `wrangler secret put <NOMBRE>` y la configuración no secreta se copia desde `apps/web/wrangler.example.jsonc` a `apps/web/wrangler.jsonc` (ignorado por Git).

---

## 5. Comandos de Desarrollo, Pruebas y Despliegue

```bash
# Instalar dependencias
bun install

# Verificación de tipos y suite de pruebas
bun run typecheck
bun run test

# Desarrollo local (PGlite embebido + Vite dev)
bun run dev

# Aplicar esquema y datos de demostración en DB configurada en .env
bun run db:ensure
bun run db:seed

# Compilar frontend y desplegar Worker + Assets en Cloudflare
bun --filter @gobuss/web build
bun run deploy:web
```
