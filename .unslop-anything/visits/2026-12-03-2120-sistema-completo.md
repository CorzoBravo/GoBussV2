# Dr. Unslopovich's visit report

Dr. Unslopovich's diagnosis
Verdict: La interfaz mezclaba etiquetas en mayúsculas con espaciado, tarjetas redundantes, entradas sin `<label>`, un `<div>` clickable en el escáner del conductor y datos de respaldo inventados cuando faltaban cooperativas.
Stack: React 19, TypeScript, Vite 6, Tailwind CSS 3 (web)
Reviewed: Todo `apps/web/src` (Landing, Login, Register, MainLayout, Dashboard, BoletosList, AsientosModal, MisBoletos, ConductorDashboard, CooperativasPage, RutasPage, UnidadesPage, ConductoresPage, AyudantesPage, HorariosPage, ReportesPage) desde código fuente y detector estático.
Score: 15/24 Admitted  Task path 3 · Truth 2 · Native fit ~2 · States ~2 · Access ~3 · Specificity 3
Performance: Not profiled.

## Cambios aplicados por pantalla

- **Base global (`index.css`, `components/PageState.tsx`, `App.tsx`)**: Color scheme y `accent-color` en `:root`, foco `:focus-visible` con soporte `forced-colors: active`, tamaño mínimo `max(1rem, 1em)` en móvil, `:user-invalid` en inputs, esqueletos `.gb-skeleton` sujetos a `prefers-reduced-motion: no-preference`, cabecera sin tarjeta (`PageHeader`), `ErrorBanner` / `EmptyState` / `TableSkeleton`, y títulos por ruta (`RouteTitleSync`).
- **Layout y autenticación (`MainLayout.tsx`, `Login.tsx`, `Register.tsx`)**: Eliminada la tarjeta interna del sidebar y el `tracked-caps-label`, buscador lateral solo cuando hay más de 5 destinos, skip link al contenido, cierre con `Escape` en móvil; en `Login` y `Register` se vincularon todos los `<label htmlFor>`, se añadieron `autoComplete`/`inputMode`, botón mostrar/ocultar contraseña (`aria-pressed`), alertas inline `role="alert"` y enlace de regreso al buscador.
- **Landing pública (`Landing.tsx`)**: Eliminados los 7 hallazgos del detector, suprimido el fallback inventado de cooperativas cuando el API devuelve vacío, buscador envuelto en `<search>`, reducción de tarjetas anidadas en beneficios/pasos/cooperativas, cifras con `tabular-nums`, y `<dialog>` con cierre por backdrop.
- **Pasajero y conductor (`AsientosModal.tsx`, `BoletosList.tsx`, `MisBoletos.tsx`, `ConductorDashboard.tsx`)**: Diálogos nativos `<dialog>` con `showModal()` para mapa de asientos, QR, billetera y cancelación (reemplazando `window.confirm`); eliminados los emojis y el círculo decorativo de `AsientosModal`; sustituido el `<div>` clickable del conductor por `<button type="button" aria-pressed>`; añadido `<label htmlFor>` al lector USB/manual y estados de carga/error/vacío en todas las vistas.
- **Dashboard y operación (`Dashboard.tsx`, `CooperativasPage.tsx`, `RutasPage.tsx`, `UnidadesPage.tsx`, `ConductoresPage.tsx`, `AyudantesPage.tsx`, `HorariosPage.tsx`, `ReportesPage.tsx`)**: KPIs consolidados en una banda única, "Próximas salidas" priorizada antes de las gráficas, barras de progreso animadas con `scaleX` y `motion-reduce:transition-none`, icono `CalendarRange` en lugar de `Wand2`, etiquetas `<label htmlFor>` en todos los formularios, tablas con `<caption>`, `scope="col"` y alternativa tabular accesible en `ReportesPage`.

## Score después del tratamiento

Score: 22/24 Discharged  Task path 4 · Truth 4 · Native fit ~4 · States ~4 · Access ~3 · Specificity 3
Task path 3 -> 4
Truth 2 -> 4
Native fit ~2 -> ~4
States ~2 -> ~4
Access ~3 -> ~3
Specificity 3 -> 3

## Self-check

1. **Cover the logo.** El buscador de rutas interprovinciales en Ecuador, mapa de asientos en tiempo real, veredicto de abordaje offline Ed25519 y despacho por cooperativa identifican directamente a GoBuss.
2. **The neighbor test.** Se evitó el patrón genérico de tarjetas con iconos teñidos y encabezados "Overview": se adoptó densidad operativa tipo tablero de salidas con `tabular-nums`, banda única de métricas y despacho de próximas salidas arriba.
3. **Count the containers.** Bajó el número de contenedores: se quitaron las tarjetas de encabezado en todas las vistas internas (`PageHeader`), las tarjetas en beneficios/pasos/cooperativas de `Landing`, las tarjetas anidadas en `HorariosPage` y las tarjetas individuales de KPI en `Dashboard`.
4. **Count the colors.** `#0284c7` (`brand-600`) marca acciones primarias y selección; `emerald`, `amber` y `red` quedan reservados a disponibilidad, alertas de ocupación/offline y errores o cancelaciones.
5. **Find the dots.** No quedan puntos decorativos; los estados de boleto, cooperativa y conexión combinan icono y texto descriptivo.
6. **Find the task.** El buscador público y la lista de próximas salidas permanecen al frente; en el conductor, el selector de viaje y la entrada de verificación ocupan el flujo principal con objetivos de 44px.
7. **Run the detector.** `detect.js apps/web/src --platform web` -> 0 findings (0 errores, sin `unslop-anything-ignore`).
8. **The fresh look.** No se ejecutó un subagente con capturas de pantalla en vivo (solo revisión estática de código y pruebas automatizadas).
9. **Not checked.** No se realizó inspección visual ni captura de pantalla en navegador a 375/768/1280/1920 px, zoom al 200%, modo oscuro ni perfilado de rendimiento en tiempo de ejecución.

Not checked
- Inspección visual en navegador (375, 768, 1280, 1920 px y zoom al 200%) y pruebas manuales de lector de pantalla.
- Perfilado de rendimiento en ejecución (Performance: Not profiled).
