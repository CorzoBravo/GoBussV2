# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

GoBuss v2: SaaS B2B2C para venta, emisión criptográfica (QR Ed25519) y verificación online/offline de boletos de bus interprovincial. Bun monorepo en TypeScript; la documentación y los textos de UI están en español. Más detalle en `docs/` (ARQUITECTURA, DOCUMENTACION_TECNICA, SEGURIDAD).

## Commits

Todo commit que haga Claude debe terminar con este trailer de coautor, separado del cuerpo por una línea en blanco, para que GitHub atribuya el commit a `claude` junto con el autor:

```
Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
```

Los mensajes siguen el formato `tipo(ámbito): resumen` en español (`feat`, `fix`, `docs`, `test`, ...). No se hace commit directo a `main` (dispara el despliegue a producción): trabajar en una rama `feat/**` y abrir PR.

## Comandos

Bun `1.4.2` (fijado en CI). Ejecutar desde la raíz:

```powershell
bun install
bun run apps/api/src/scripts/gen-keys.ts   # genera ED25519_PRIVATE_KEY / PUBLIC_KEY para .env
bun run db:push                            # drizzle-kit push
bun run db:seed                            # datos QA (apps/api/src/db/seed-qa.ts)
bun run dev                                # API :3000 + Vite :5173 (proxy /api -> :3000)
bun run typecheck                          # shared + api + web
bun run test                               # shared -> api (bun test) -> web (vitest)
bun run build
```

- Un solo test de la API: `cd apps/api && bun test src/__tests__/geo-risk.test.ts` (añadir `-t "nombre"` para un caso).
- Un solo test del web: `cd apps/web && bunx vitest run src/__tests__/offline-verifier.test.tsx`.
- Test de shared: `bun --filter @gobuss/shared test`.
- No hay linter configurado; `typecheck` (tsc estricto, `tsconfig.base.json`) es la verificación estática.
- Despliegue: `bun run deploy:web` (build + `wrangler deploy`). Requiere copiar `apps/web/wrangler.example.jsonc` a `apps/web/wrangler.jsonc` (gitignored) con el ID de Hyperdrive; CI lo genera con un ID de relleno. Push a `main` pasa por `ci.yml` y luego `deploy.yml` con aprobación del entorno `production`.
- Inicializar tablas en una BD remota: `bun --filter @gobuss/api db:ensure`.

## Arquitectura

**Dos runtimes, un solo `createApp`.** `apps/api/src/app.ts` construye la app Hono a partir de un objeto `AppDeps` (`middleware/auth-guard.ts`): db, auth, locks, realtime, emailQueue, payment, pdf, edgeCache, etc. Cada entrypoint inyecta implementaciones distintas:

| | `src/index.ts` (Bun/Docker) | `src/worker.ts` (Cloudflare Workers) |
|---|---|---|
| DB | PGlite (`pglite://...`) o Postgres vía `openDatabase` | Postgres vía Hyperdrive (`env.HYPERDRIVE`) o `DATABASE_URL` |
| Locks de asientos | Redis o `MemorySeatLockManager` | Durable Object `SeatRoomDO` (`durable-seat-locks`) o `postgres-seat-locks` |
| Cola de email | BullMQ o memoria | `worker-email-queue` |
| PDF | Typst (`pdf-typst`) | pdf-lib (`pdf-worker`) |

Al añadir una dependencia de infraestructura, defínela como interfaz en `services/*-types.ts` / `AppDeps` e implementa ambas variantes; no uses APIs de Node/Bun dentro de código compartido por el Worker. El Worker además sirve el SPA con `env.ASSETS` para rutas que no empiezan por `/api`, y `apps/web` usa `@cloudflare/vite-plugin` (desactivado bajo `VITEST`).

**Rutas** en `apps/api/src/routes/*` son factorías `buildXRoutes(deps)` montadas bajo `/api`. Auth es Better Auth (`src/auth`), cookies httpOnly. Roles en `user.role`: `ADMIN | COOPERATIVA | CONDUCTOR | USUARIO`; la autorización está en `middleware/auth-guard.ts` (incluye verificación opcional de Cloudflare Access para admin) y es multi-cooperativa (un usuario COOPERATIVA solo opera sobre su cooperativa). Varias operaciones (p. ej. editar rutas/tarifas, gestionar riesgos) están restringidas a ADMIN.

**Base de datos.** Esquema Drizzle en `db/schema.ts`; además `db/ensure-schema.ts` contiene SQL `CREATE TABLE IF NOT EXISTS` ejecutado al arrancar — **un cambio de esquema debe reflejarse en ambos archivos**. `db/pg.ts` es la capa Postgres; `db/index.ts` añade PGlite (misma API de consultas).

**Boletos y verificación offline.** `packages/shared` (`@gobuss/shared`) contiene los schemas Zod compartidos por api y web y `qr-crypto.ts` (firma/verificación Ed25519 del token de boleto, protocolo `GB1`). La API firma con la clave privada; el PWA web verifica offline con la pública (Dexie en `web/src/services/offline-db.ts`, escáner @zxing). Los asientos se bloquean con locks temporales y se difunden por SSE (`services/realtime-sse.ts`, Redis pub/sub cuando existe).

**Compras y riesgo.** `services/geo-risk.ts` + `routes/ubicacion.ts` puntúan el riesgo de las compras (ubicación por IP/GPS); solo las de riesgo MEDIO/ALTO se auditan para el admin. El pago es `SimulatedPaymentGateway`. Wallet passes (Google/Apple) en `services/wallet-pass.ts` degradan a vista previa QA sin credenciales.

**Web** (`apps/web`): React 19 + Vite + Tailwind + react-router, páginas por rol bajo `src/pages/*`, cliente HTTP en `services/api.ts`, mapas Leaflet/OSM (`CityMapPicker`).

## Operación

Respaldo diario cifrado (`backup.yml`) y chequeo de salud cada 15 min (`uptime.yml`) corren en GitHub Actions; ver `docs/OPERACION.md`. Los textos legales están en `apps/web/src/pages/public/LegalPage.tsx` (`/privacidad`, `/terminos`) y deben actualizarse si cambian los datos que se recopilan o el estado del pago simulado.

## Pruebas

- API: `bun test` con suite E2E (`gobuss-v2.e2e.test.ts`) que levanta PGlite en memoria + `createApp` con `MemorySeatLockManager`/`MemoryEmailQueue` y llama a la app con `app.request`; no requiere Postgres ni Redis.
- Web: Vitest + jsdom.

## Entorno

Copiar `.env.example` a `.env` (leído por `index.ts` desde la raíz). Sin `REDIS_URL` se usan locks/colas en memoria. `db:seed` en BD remota exige `SEED_*_PASSWORD` explícitas (≥12 caracteres); con PGlite local genera contraseñas aleatorias y las imprime una vez.
