# GoBuss v2

Plataforma SaaS B2B2C para venta, emisión criptográfica y verificación **online/offline** de boletos de transporte terrestre interprovincial.

Este repositorio contiene el proyecto **GoBuss v2** completamente desacoplado de la versión Java/Spring heredada (`GoBussWeb`), implementado como un monorepo TypeScript sobre **Bun**.

---

## Documentación del Proyecto

| Documento | Contenido |
|---|---|
| [docs/PROPUESTA_TECNICA_CLOUDFLARE.md](./docs/PROPUESTA_TECNICA_CLOUDFLARE.md) | Propuesta técnica y resumen de arquitectura en producción (`gobussec.com`) para evaluación en Cloudflare |
| [docs/DOCUMENTACION_TECNICA.md](./docs/DOCUMENTACION_TECNICA.md) | Stack dual (Cloudflare Workers + Bun/Docker), modelo relacional Drizzle (17 tablas), endpoints REST/SSE, variables `.env` y pruebas |
| [docs/ARQUITECTURA.md](./docs/ARQUITECTURA.md) | Diagramas de producción Cloudflare y Docker, flujos (Locks/SSE, PDF, PWA Offline-First con Dexie + Ed25519) y ADRs |
| [docs/SEGURIDAD.md](./docs/SEGURIDAD.md) | Modelo de amenazas, Better Auth (`httpOnly`), matriz RBAC multi-cooperativa, protocolo `GB1` Ed25519 y seguridad en Cloudflare |

---

## Estructura del Monorepo

```text
GoBussV2/
├── package.json                 # Bun workspaces + scripts raíz (incluye deploy:web)
├── tsconfig.base.json           # Configuración TypeScript estricta compartida
├── .env.example                 # Plantilla de variables de entorno (local y Supabase)
├── docker-compose.yml           # PostgreSQL 17 + Redis 7 + API Bun/Typst + Nginx (piloto/QA)
├── docs/                        # Documentación técnica, arquitectura, seguridad e informe Cloudflare
├── packages/
│   └── shared/                  # @gobuss/shared (Zod schemas + firma/verificación Ed25519)
└── apps/
    ├── api/                     # @gobuss/api (Hono + Drizzle + Better Auth + Wallet + Brevo)
    │   ├── src/index.ts         # Entrypoint Bun / Docker (Redis + BullMQ + Typst)
    │   └── src/worker.ts        # Entrypoint Cloudflare Workers (Hyperdrive + Postgres locks + pdf-lib)
    └── web/                     # @gobuss/web (React 19 + Vite + Tailwind + SSE + Dexie PWA)
        ├── wrangler.example.jsonc # Plantilla Worker unificado gobuss-web (Static Assets + /api/* + Hyperdrive)
        └── public/_headers      # Cabeceras de seguridad para Cloudflare Workers Static Assets
```

---

## Arranque Rápido

### 1. Requisitos
- **Desarrollo local:** [Bun](https://bun.sh/) `1.4.2+` y PostgreSQL `17` (opcionalmente Redis `7`; si `REDIS_URL` no se define, el servidor usa locks y colas equivalentes en memoria para desarrollo).
- **Contenedores:** Docker + Docker Compose.

### 2. Configurar Variables y Claves Ed25519

```powershell
copy .env.example .env
bun install
bun run apps/api/src/scripts/gen-keys.ts
```

Copia `ED25519_PRIVATE_KEY` y `ED25519_PUBLIC_KEY` generados en `.env`, y define `BETTER_AUTH_SECRET` (mínimo 32 caracteres) y la contraseña de PostgreSQL.

### 3. Modo Docker Compose (Recomendado para Piloto/QA)

```powershell
docker compose up -d --build
```

La interfaz queda expuesta en `http://127.0.0.1:58081` detrás de Nginx (PostgreSQL y Redis permanecen aislados en la red interna de Docker).

### 4. Modo Desarrollo Local

```powershell
bun run db:push
bun run db:seed
bun run dev
```

- Web Vite: `http://localhost:5173` (proxy `/api` → `http://localhost:3000`)
- API Hono: `http://localhost:3000/api/health`

### Cuentas Semilla y Datos Demo (`bun run db:seed`)

Por seguridad, el repositorio **no incluye contraseñas predeterminadas** para bases de datos remotas:
- En desarrollo local (`DATABASE_URL=pglite://...`), si no defines `SEED_*_PASSWORD` en `.env`, `db:seed` genera claves aleatorias de sesión local y las imprime una sola vez en la consola.
- En PostgreSQL / Supabase remoto, `db:seed` exige contraseñas fuertes explícitas (mínimo 12 caracteres) mediante las variables `SEED_ADMIN_PASSWORD`, `SEED_COOP_PASSWORD`, `SEED_COOP_SUR_PASSWORD`, `SEED_USER_PASSWORD` y `SEED_DRIVER_PASSWORD` en `.env` (ignorado por Git).

---

## Despliegue en Producción (Cloudflare + Supabase)

La aplicación está publicada en **`https://gobussec.com`** mediante un Worker unificado (`gobuss-web`) en **Cloudflare Workers** + **Workers Static Assets** + **Cloudflare Hyperdrive** conectado a **Supabase PostgreSQL**.

Para desplegar desde tu entorno:
1. Copia `apps/web/wrangler.example.jsonc` a `apps/web/wrangler.jsonc` (ignorado por Git) y coloca tu `HYPERDRIVE` ID.
2. Configura los secretos en Cloudflare (`BETTER_AUTH_SECRET`, `ED25519_PRIVATE_KEY`, `ED25519_PUBLIC_KEY`, `BREVO_API_KEY`).
3. Ejecuta:

```powershell
# Inicializar tablas en una BD PostgreSQL/Supabase (usando DATABASE_URL)
bun --filter @gobuss/api db:ensure

# Compilar SPA + Worker y desplegar a gobussec.com
bun run deploy:web
```

Consulta [docs/PROPUESTA_TECNICA_CLOUDFLARE.md](./docs/PROPUESTA_TECNICA_CLOUDFLARE.md) para el detalle completo de arquitectura y operación.

### CI/CD y Aprobación Previa al Despliegue

Cada `push` a `main` ejecuta automáticamente la verificación completa (`typecheck`, `test` y `build`) en GitHub Actions y se detiene en la compuerta de aprobación del entorno **`production`** ([deploy.yml](./.github/workflows/deploy.yml)) para revisar los cambios antes de publicar en `gobussec.com`.

En **GitHub → Settings → Environments → `production`** deben estar configurados los secretos:
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_HYPERDRIVE_ID`

---

## Verificación y Pruebas

```powershell
bun run typecheck   # Chequeo TypeScript estricto en shared, api y web
bun run test        # Tests Ed25519 + suite E2E PGlite/Typst + Worker adapters (pdf-lib/Postgres locks) + Vitest web
bun run build       # Bundles de producción para API y Web
```
