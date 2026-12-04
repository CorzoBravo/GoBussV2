# Chart

Stack: React 19, TypeScript, Vite 6, Tailwind CSS 3, React Router 7, Recharts, Lucide
Platforms: web
Visits: on

## Top tasks
1. Buscar salidas interprovinciales, elegir asiento en tiempo real y emitir pase QR (`/` y `/dashboard/boletos`).
2. Gestionar rutas, unidades, conductores y horarios recurrentes (`/dashboard`, `/dashboard/horarios`, `/dashboard/rutas`).
3. Verificar boletos con código QR en línea o sin conexión en terminal/carretera (`/dashboard/conductor`).

## Users and context
Pasajeros consultando horarios y comprando boletos desde móvil o escritorio; personal de cooperativas administrando flota y salidas en escritorio; conductores validando pases QR con una mano bajo luz solar en terminal y carretera (incluso sin señal).

## Brand
- Color: `#0284c7` (`brand-600`, azul interprovincial) sobre neutros cálidos `stone` (`surface-50` a `surface-900`) y semánticos `emerald` / `amber` / `red`.
- Type: Pila sans del sistema (`font-sans`) con `tabular-nums` en horas, tarifas, cédulas, RUC, placas y conteos de asientos; `font-mono` en placas, cédulas y tokens QR.
- Keep: Identidad GoBuss con barra superior pública, buscador sobre fotografía hero ecuatoriana (`/hero-ecuador.jpg`), cifras en USD Ecuador (`formatCurrencyEC`) y formato horario/fecha `es-EC` (`America/Guayaquil`).
- Style: none

## Accepted
- Sin excepciones pendientes en el detector: `apps/web/src` mantiene 0 hallazgos con `--platform web`.

## Off limits
- Lógica de negocio, endpoints API, contratos JSON, criptografía Ed25519 offline (`packages/shared`, `apps/web/src/services/offline-db.ts`) y la exportación `useCoopRucSelector` en `UnidadesPage.tsx`.
