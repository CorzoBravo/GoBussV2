# Seguridad y Modelo de Amenazas — GoBuss v2

Este documento describe los controles de seguridad aplicados en **GoBuss v2** tanto en el entorno en producción (**Cloudflare Workers + Hyperdrive + Supabase PostgreSQL**) como en el despliegue local con Docker/Bun.

> [!IMPORTANT]
> **Política de repositorio público:** Este repositorio no almacena credenciales, identificadores internos de Hyperdrive, hosts de base de datos, versiones de despliegue ni contraseñas por defecto. Toda credencial sensible se inyecta mediante **Cloudflare Secrets** o variables locales en `.env` (ignorado por Git).

---

## 1. Autenticación y Gestión de Sesiones

- **Motor:** Better Auth con sesiones respaldadas en base de datos (`user`, `session`, `account`, `verification`) sobre Drizzle ORM y PostgreSQL.
- **Cookies endurecidas:**
  - `httpOnly: true` — bloquea el acceso al token de sesión desde JavaScript del navegador (mitigación frente a XSS).
  - `Secure: true` en producción HTTPS (`gobussec.com`) y política `SameSite` adecuada para evitar CSRF.
- **Identificadores soportados:** Cédula ecuatoriana / RUC, correo electrónico o nombre de usuario administrativo, con hash criptográfico gestionado por Better Auth.
- **Cuentas temporales de conductores (24 h):** Las cooperativas emiten credenciales temporales con expiración automática para el módulo operativo en ruta (`CONDUCTOR`), sin permisos de administración ni visibilidad sobre otras cooperativas.

---

## 2. Autorización y Matriz RBAC Multi-Cooperativa

El acceso se valida en el servidor (`auth-guard.ts`) antes de ejecutar cualquier mutación o lectura protegida. El aislamiento multi-inquilino garantiza que cada cooperativa acceda únicamente a sus propias unidades, horarios, boletos y métricas.

| Rol | Alcance de Datos | Capacidades Principales |
|---|---|---|
| `ADMIN` | Global (plataforma) | Gestión de cooperativas, ciudades, rutas generales, usuarios y métricas globales |
| `COOPERATIVA` | Aislado por `cooperativaId` | Unidades, rutas finales, horarios, conductores/ayudantes, métricas de ocupación y ventas |
| `CLIENTE` | Propio (`usuarioId`) | Búsqueda pública, reserva temporal de asientos, compra, descarga PDF/Wallet y cancelación |
| `CONDUCTOR` | Horario / unidad asignada | Escaneo y validación offline/online de boletos QR (`GB1`) e historial de abordaje |

---

## 3. Integridad Criptográfica de Boletos Offline (`GB1` + Ed25519)

En carreteras interprovinciales de Ecuador (zonas andinas o rurales) la conectividad móvil es intermitente. GoBuss evita la dependencia total de la red al abordar:

1. **Firma asimétrica en emisión:** El backend firma el payload del boleto (`v`, `id`, `cod`, `hid`, `uid`, `asientos`, `doc`, `exp`) con la llave privada **Ed25519** almacenada exclusivamente en **Cloudflare Secrets** (`ED25519_PRIVATE_KEY`).
2. **Verificación offline en PWA:** La aplicación del conductor sincroniza la llave pública (`ED25519_PUBLIC_KEY` vía `GET /api/health` / `GET /api/public-key`) y las listas de abordaje en IndexedDB (Dexie). En campo, valida el token `GB1` mediante WebCrypto API sin requerir conexión a internet.
3. **Detección anti-duplicado:** Cada lectura queda registrada en `abordaje_logs` (y sincronizada al recuperar señal), evitando que un mismo código QR se utilice dos veces.

---

## 4. Concurrencia, Integridad Transaccional y Rate Limiting

- **Anti-doble venta de asientos:**
  - Bloqueo temporal de **15 minutos** almacenado en PostgreSQL (`seat_locks` en Cloudflare Workers, o Redis `SET NX PX` en modo Bun/Docker).
  - Confirmación de compra mediante transacción SQL con `SELECT ... FOR UPDATE` sobre `asientos_horario` e índice único compuesto `(horario_id, numero_asiento)`.
- **Limitación de tasa (`Rate Limiting`):** Ventana deslizante respaldada en la tabla `rate_limits` (Workers) o Redis (Docker) para proteger autenticación, creación de reservas y endpoints públicos.

---

## 5. Seguridad Perimetral e Infraestructura (Cloudflare + Supabase)

- **Tráfico perimetral:** DNS, proxy inverso, TLS 1.3 obligatorio y mitigación DDoS automática en Cloudflare Edge para `gobussec.com`.
- **Cabeceras HTTP de seguridad (`apps/web/public/_headers`):**
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy` restrictivo y `Content-Security-Policy` para los recursos estáticos.
- **Aislamiento de base de datos:** El Worker nunca expone la cadena de conexión directa de Supabase. Se conecta mediante **Cloudflare Hyperdrive** con caché deshabilitada para lecturas transaccionales frescas, y las credenciales reales residen en variables/secrets administrados fuera del control de versiones.
- **Secretos del entorno de demostración:**
  - `apps/web/wrangler.jsonc` está excluido en `.gitignore`; el repositorio solo incluye `apps/web/wrangler.example.jsonc` con marcadores (`<TU_HYPERDRIVE_ID>`).
  - El script de semilla (`apps/api/src/db/seed-qa.ts`) no contiene contraseñas fijas: exige variables `SEED_*_PASSWORD` explícitas al ejecutarse contra bases remotas y genera contraseñas aleatorias efímeras solo en bases locales `pglite://`.

---

## 6. Checklist Operativo de Seguridad

- [x] Sin contraseñas ni secretos en `README.md`, código fuente o documentación pública.
- [x] `wrangler.jsonc` y `.env` excluidos en `.gitignore`.
- [x] Secretos (`BETTER_AUTH_SECRET`, `ED25519_PRIVATE_KEY`, `ED25519_PUBLIC_KEY`, `BREVO_API_KEY`) gestionados con `wrangler secret put`.
- [ ] **Rotación recomendada antes de auditoría final:** Si la contraseña original de PostgreSQL en Supabase se usó en pruebas previas, rótala desde el panel de Supabase y actualiza el binding en Hyperdrive (`wrangler hyperdrive update ...`).

## Endurecimiento adicional (diciembre 2026)

- **Cédula:** el registro y el alta de conductores/ayudantes validan la cédula ecuatoriana (provincia, tercer dígito y dígito verificador módulo 10). Un documento con letras se acepta como pasaporte.
- **Intentos de login:** además del límite por IP (30/min), cada cuenta admite 8 intentos de inicio de sesión cada 15 minutos; al excederlos responde 429. Compromiso conocido: un atacante puede bloquear temporalmente a una víctima concreta; es preferible a permitir fuerza bruta.
- **IP del cliente:** en Cloudflare se usa solo `CF-Connecting-IP`. En Docker se usa `X-Real-IP` únicamente si la conexión TCP viene de una red privada (nginx); `X-Forwarded-For` se ignora.
- **Cifrado en reposo:** los celulares de usuarios, conductores y ayudantes se cifran con AES-256-GCM si `DATA_ENCRYPTION_KEY` está definida. La cédula y el correo **no** se cifran porque son identificadores de inicio de sesión y claves de búsqueda; protegerlos exigiría índices ciegos. Las coordenadas GPS ya se almacenan redondeadas a ~1 km.
- **Verificación de correo y recuperación de contraseña:** Better Auth + Brevo. El registro de pasajeros envía un enlace (vigencia 24 h) y, hasta verificarlo, `POST /api/reservas` y `POST /api/boletos` responden 403 `EMAIL_NOT_VERIFIED`. La recuperación usa enlaces de un solo uso con vigencia de 1 hora, cierra las demás sesiones al cambiar la clave y responde igual exista o no el correo. Cada destinatario admite 3 correos por hora (cuota gratuita de Brevo: 300/día). El personal (conductores, cooperativas, admin) no pasa por la verificación; su clave se gestiona con clave temporal.
