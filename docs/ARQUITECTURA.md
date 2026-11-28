# Arquitectura del Sistema — GoBuss v2

**GoBuss v2** implementa una arquitectura **B2B2C multi-cooperativa** diseñada para operar con latencia mínima en el edge sobre **Cloudflare Workers** y mantener paridad funcional en entornos locales o contenedores **Docker / Bun**.

---

## 1. Topología de Producción (Cloudflare Edge + Supabase)

```mermaid
flowchart LR
    U["Pasajero / Cooperativa / Conductor (PWA)"] -->|"HTTPS / TLS 1.3"| CF["Cloudflare Edge (gobussec.com)"]
    CF -->|"Assets estáticos (SPA React)"| ASSETS["Workers Static Assets"]
    CF -->|"/api/* (Hono REST + Polling SSE)"| WORKER["Cloudflare Worker (gobuss-web)"]
    WORKER -->|"Pool TCP TLS"| HD["Cloudflare Hyperdrive"]
    HD -->|"PostgreSQL 17"| SUPA[("Supabase PostgreSQL")]
    WORKER -->|"HTTPS API"| BREVO["Brevo (info@gobussec.com)"]
```

### Flujo de Comunicación en Producción
1. **Frontend SPA (`apps/web`):** Compilado con Vite (`React 19 + Tailwind CSS + Dexie PWA`) y servido directamente desde **Workers Static Assets**.
2. **Backend API (`apps/api`):** Enrutador **Hono** ejecutándose dentro del mismo Worker (`apps/api/src/worker.ts`) para rutas `/api/*`, eliminando problemas de CORS entre dominio y API.
3. **Persistencia y Concurrencia (`Hyperdrive + Supabase`):** `postgres-js` con `prepare: false` sobre el binding `HYPERDRIVE` de Cloudflare. Gestiona las 17 tablas del esquema relacional, los bloqueos temporales de asientos (`seat_locks`) y el rate limiting (`rate_limits`).
4. **Correo Transaccional:** Cloudflare Email Routing recibe mensajes en `info@gobussec.com` y la API despacha confirmaciones y boletos mediante **Brevo API** usando `fetch` nativo.

---

## 2. Topología Dual-Runtime (Cloudflare Workers vs. Bun / Docker)

El núcleo de negocio en `apps/api/src/app.ts` es agnóstico al runtime y recibe adaptadores inyectables según el entorno de ejecución:

| Capacidad | Producción (`worker.ts` — Edge) | Local / Docker (`index.ts` — Bun) |
|---|---|---|
| **Base de datos** | `postgres-js` + Cloudflare Hyperdrive → Supabase | PostgreSQL (Docker) o PGlite embebido (`pglite://`) |
| **Seat Locks (15 min)** | `PostgresSeatLockManager` (`seat_locks`) | `RedisSeatLockManager` (`SET NX PX`) o memoria |
| **Rate Limiting** | `PostgresRateLimiter` (`rate_limits`) | Redis o memoria |
| **Generación PDF** | `workerPdfGenerator` (`pdf-lib` puro JS en V8) | `Typst` binario nativo o `pdf-lib` fallback |
| **Cola de correos** | `WorkerEmailQueue` (Brevo REST API directa) | BullMQ + Redis / envío directo |
| **Actualización de asientos** | SSE con polling optimizado (4 s / 20 s en edge) | SSE con Redis Pub/Sub en tiempo real |

---

## 3. Flujos Críticos del Sistema

### A. Reserva y Emisión Atómica de Boletos
1. El pasajero busca rutas en `es-EC` (`GET /api/horarios/search`) con origen, destino y fecha.
2. Al seleccionar asientos, solicita bloqueo temporal de 15 minutos (`POST /api/horarios/:id/lock`).
3. Durante la confirmación (`POST /api/boletos`), la base de datos ejecuta una transacción con `SELECT ... FOR UPDATE` sobre `asientos_horario`, verifica que no exista colisión ni expiración del lock, emite el boleto y firma el token `GB1` con **Ed25519**.
4. El pasajero descarga el boleto PDF al instante y el resumen se envía por correo si hay proveedor configurado.

### B. Abordaje Offline-First (PWA Conductor)
1. Antes de salir de terminal, la PWA del conductor autenticado sincroniza el manifiesto de pasajeros del viaje asignado y la clave pública Ed25519 en IndexedDB (`Dexie`).
2. En ruta sin señal celular, el lector QR valida la firma Ed25519 localmente en milisegundos y marca el abordaje en una cola offline.
3. Al recuperar conectividad, los eventos pendientes se reconcilian contra `POST /api/abordaje/sync`.

---

## 4. Decisiones de Arquitectura (ADRs)

- **ADR-01 — Monolito modular Hono en Worker unificado:** Servir SPA + API bajo un mismo origen (`gobussec.com`) simplifica cookies `httpOnly`, reduce latencia y evita preflights CORS.
- **ADR-02 — Adaptadores por interfaz (`SeatLockManager`, `PdfGenerator`, `EmailQueue`):** Permite desplegar en V8 isolates sin dependencias nativas de Linux (como Redis TCP o binarios Typst), preservando el soporte Docker para despliegues on-premise.
- **ADR-03 — Hyperdrive sin caché de consultas transaccionales:** Garantiza consistencia inmediata en disponibilidad de asientos y autenticación tras rotaciones o compras concurrentes.
- **ADR-04 — Firma offline Ed25519 (`GB1`):** Abarata y asegura la validación en carreteras sin cobertura 4G sin requerir consultas al servidor por cada escaneo.
