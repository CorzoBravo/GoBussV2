# GoBuss v2 — Propuesta Técnica y Plan de Uso de Créditos Cloudflare

Versión 1.0 · 28 de noviembre de 2026 · https://gobussec.com

## 1. Resumen ejecutivo

GoBuss v2 es una plataforma SaaS B2B2C para la venta, emisión criptográfica y verificación online/offline de boletos de transporte terrestre interprovincial en Ecuador. Las cooperativas de transporte gestionan rutas, horarios y ventas; los pasajeros compran y reciben su boleto digital; los conductores verifican los boletos al abordar, incluso sin cobertura de red.

La plataforma ya opera en producción sobre Cloudflare Workers, Workers Static Assets y Hyperdrive, con base de datos PostgreSQL en Supabase, sin servidores propios y con un costo de infraestructura actual de 0 USD/mes (planes gratuitos). Este documento describe la arquitectura vigente, sus límites y el plan para usar los créditos del programa Cloudflare for Startups durante 12 meses.

## 2. Problema y propuesta de valor

El transporte interprovincial depende en gran parte de boletos en papel, ventas en ventanilla y verificación manual. Esto genera filas, fraude por boletos duplicados, poca trazabilidad para las cooperativas y dificultad para controlar el abordaje en carretera, donde la señal es intermitente.

| Actor | Necesidad | Solución GoBuss |
| --- | --- | --- |
| Pasajero | Comprar sin ir a ventanilla y elegir asiento | Compra en línea, mapa de asientos en vivo, boleto PDF por correo y pase para Wallet |
| Cooperativa | Vender, controlar y reportar | Panel con rutas, horarios, ventas y reportes en PDF, con acceso separado por cooperativa |
| Conductor | Verificar boletos sin depender de la red | PWA con verificación criptográfica local y sincronización posterior |
| Plataforma | Evitar fraude y doble venta | Boletos firmados con Ed25519 y bloqueo transaccional de asientos |

## 3. Estado actual en producción

| Componente | Tecnología | Estado |
| --- | --- | --- |
| Frontend (SPA + PWA) | React 19, Vite, Tailwind sobre Workers Static Assets | En vivo |
| API | Hono, Drizzle y Better Auth en un Worker unificado | En vivo |
| Conexión a base de datos | Cloudflare Hyperdrive | En vivo |
| Base de datos | PostgreSQL en Supabase (17 tablas) | En vivo |
| Correo entrante | Cloudflare Email Routing | Activo |
| Correo transaccional | Brevo API (boletos PDF adjuntos) | Configurado |
| Dominio y DNS | Cloudflare Registrar y DNS | Activo hasta noviembre de 2027 |

Frontend y API comparten el mismo origen HTTPS. Esto permite usar cookies de sesión `httpOnly` y `Secure` sin configuraciones de CORS entre dominios.

## 4. Arquitectura en Cloudflare

```text
Navegador / PWA conductor
        │  HTTPS (gobussec.com)
        ▼
Cloudflare Edge (TLS, DDoS)
   ├── /*      → Workers Static Assets (SPA React + PWA)
   └── /api/*  → Worker gobuss-web (Hono)
                    ├── Better Auth (sesiones httpOnly)
                    ├── Bloqueo de asientos y rate limit (PostgreSQL)
                    ├── Firma de boletos GB1 (Ed25519)
                    ├── PDF con QR (pdf-lib) y pases Wallet
                    └── Hyperdrive ──► Supabase PostgreSQL
                    └── ctx.waitUntil ──► Brevo (correo)
```

### Flujos principales

**Reserva de asientos.** Una transacción ACID limpia bloqueos vencidos, detecta conflictos y registra el bloqueo del asiento con una vigencia de 15 minutos. Así se evita vender dos veces el mismo asiento.

**Mapa de asientos en tiempo casi real.** El servidor emite eventos SSE: envía el estado inicial, consulta cambios cada 4 segundos y cierra la conexión a los 20 segundos para que el navegador reconecte automáticamente dentro de los límites del entorno serverless.

**Emisión del boleto.** Al confirmar la compra, la API firma un token compacto con Ed25519 dentro de una transacción con bloqueo de fila, genera el PDF con código QR vectorial y lo envía por correo en segundo plano.

**Verificación en carretera.** El conductor descarga el manifiesto del horario y la clave pública. Con señal, valida contra el servidor; sin señal, verifica la firma localmente en el navegador, guarda los escaneos en IndexedDB y los concilia al recuperar la conexión.

### Un mismo código, tres entornos

Las dependencias se abstraen detrás de interfaces (bloqueo de asientos, generador de PDF, cola de correo), lo que permite ejecutar el mismo código en tres entornos.

| Capa | Producción (Cloudflare) | Desarrollo local (Bun) | Piloto (Docker Compose) |
| --- | --- | --- | --- |
| Frontend | Workers Static Assets | Vite | Nginx |
| API | Cloudflare Workers | Bun | Bun en contenedor |
| Base de datos | Supabase vía Hyperdrive | PGlite o PostgreSQL | PostgreSQL 17 |
| Bloqueos y rate limit | PostgreSQL | Memoria o Redis | Redis |
| Cola de correo | `ctx.waitUntil` | Memoria | BullMQ |
| Generador de PDF | pdf-lib | Typst | Typst |

## 5. Seguridad por diseño

- **Autenticación:** Better Auth con cookies `httpOnly` y `Secure`, sin tokens expuestos al JavaScript del navegador.
- **Autorización:** control de acceso por roles (administrador, cooperativa, conductor, pasajero), con aislamiento de datos entre cooperativas.
- **Boletos:** protocolo propio `GB1` con firma Ed25519. La clave privada vive únicamente como secreto del Worker; la clave pública se distribuye a los conductores para verificar.
- **Secretos:** gestionados con Wrangler Secrets, nunca en archivos de configuración ni en el repositorio.
- **Borde:** TLS y mitigación DDoS de Cloudflare, cabeceras de seguridad servidas con los assets estáticos y límite de tasa por IP en endpoints sensibles.
- **Datos:** acceso a PostgreSQL únicamente desde el Worker, mediante Hyperdrive.

El detalle del modelo de amenazas y la matriz de permisos se encuentra en `docs/SEGURIDAD.md`.

## 6. Limitaciones del plan gratuito

| Límite | Impacto en GoBuss |
| --- | --- |
| Workers Free: 100 000 peticiones/día y 10 ms de CPU por invocación | Los picos de venta y la generación de PDF o la firma pueden acercarse al límite |
| Hyperdrive Free: 100 000 consultas/día | El sondeo de asientos y las transacciones de compra consumen cuota rápidamente |
| Supabase Free: 500 MB y pausa tras 7 días sin actividad | Riesgo de indisponibilidad en periodos de poca actividad |
| Sin conexiones persistentes con estado | El mapa de asientos usa sondeo en lugar de actualización instantánea |

## 7. Plan de uso de créditos (12 meses)

Los créditos del programa Cloudflare for Startups tienen una vigencia máxima de un año y cubren los servicios de uso variable. El registro del dominio no se paga con créditos y se mantiene como gasto propio. El plan se organiza en cuatro fases.

| Fase | Periodo | Servicios | Objetivo |
| --- | --- | --- | --- |
| 1. Estabilización | Meses 1–2 | Workers Paid, Cron Triggers, Turnstile, WAF y reglas de rate limiting | Eliminar el límite de 10 ms de CPU, mantener activa la base de datos y proteger login y compra frente a bots |
| 2. Tiempo real | Meses 3–5 | Durable Objects | Bloqueo de asientos por horario con consistencia fuerte y mapa en vivo vía WebSocket, sin sondeo |
| 3. Resiliencia | Meses 6–8 | Queues y R2 | Reintentos con cola para el correo de boletos, y respaldos y archivos en almacenamiento de objetos |
| 4. Escala | Meses 9–12 | Observabilidad (Workers Logs y Analytics), ajustes de rendimiento | Incorporar más cooperativas, medir uso real y preparar la transición a un plan de pago sostenible |

### Indicadores de éxito propuestos

| Indicador | Objetivo |
| --- | --- |
| Casos de doble venta de un mismo asiento | 0 |
| Disponibilidad mensual del sitio y la API | 99,9 % |
| Tiempo de respuesta p95 de la API | Menos de 500 ms |
| Envío del boleto por correo tras la compra | Menos de 60 segundos |
| Cooperativas activas al cierre del año | Por definir con el piloto |

## 8. Mercado y tracción

*Completar antes de enviar la solicitud:* cooperativas o terminales con las que se ha conversado, estado del piloto (fecha y ruta), número de usuarios de prueba, modelo de ingresos (comisión por boleto o suscripción por cooperativa) y equipo fundador.

## 9. Operación y despliegue

El flujo de trabajo estándar valida tipos y pruebas antes de publicar:

```powershell
bun run typecheck
bun run test
bun run deploy:web
```

Los secretos de producción se administran con `wrangler secret put` y los registros se consultan con `wrangler tail`. Los cambios de esquema se aplican con `bun --filter @gobuss/api db:ensure`. La suite de pruebas incluye pruebas unitarias del protocolo de firma, pruebas de extremo a extremo de la API y pruebas de los adaptadores específicos de Workers.

## 10. Contacto

Correo: info@gobussec.com · Sitio: https://gobussec.com
