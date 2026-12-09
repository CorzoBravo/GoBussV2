# Operación: respaldos y monitoreo (planes gratuitos)

## Respaldo de la base de datos

Workflow: `.github/workflows/backup.yml` (diario 07:00 UTC, también manual con *Run workflow*).
Hace `pg_dump` en formato custom del esquema `public`, valida que sea legible con `pg_restore --list`, lo cifra con
GPG (AES-256) y lo guarda como artefacto privado de GitHub con retención de 30 días.

**Configuración única** (GitHub → Settings → Secrets and variables → Actions):

| Secreto | Valor |
|---|---|
| `BACKUP_DATABASE_URL` | URL del *Session pooler* de Supabase (puerto 5432). La conexión directa de Supabase es solo IPv6 y los runners de GitHub no la alcanzan. |
| `BACKUP_PASSPHRASE` | Frase larga aleatoria. Guárdala también en un gestor de contraseñas: sin ella el respaldo no se puede abrir. |

**Restaurar**

```bash
gpg --batch --pinentry-mode loopback --passphrase "$BACKUP_PASSPHRASE" -o gobuss.dump -d gobuss-YYYYMMDD-HHMMSS.dump.gpg
pg_restore --clean --if-exists --no-owner --dbname "$DATABASE_URL" gobuss.dump
```

Prueba la restauración en una base vacía al menos una vez al trimestre; un respaldo sin restauración probada no es un respaldo.

**Límite conocido:** los artefactos de GitHub viven 30 días y en el mismo proveedor que el código. Para una copia
fuera de GitHub, descarga uno mensualmente y guárdalo en otro lugar (por ejemplo Google Drive).

### Claves que NO están en la base de datos

- `ED25519_PRIVATE_KEY` / `ED25519_PUBLIC_KEY`: si se pierde la privada, no se pueden emitir boletos nuevos verificables
  con la misma clave. Si se **rota**, los boletos ya emitidos dejan de validar. Guárdalas en un gestor de contraseñas.
- `DATA_ENCRYPTION_KEY`: cifra los celulares en reposo (AES-256-GCM). Es **irrecuperable**: sin ella los datos cifrados no se pueden leer, y el respaldo de la base tampoco ayuda. Guárdala en un gestor de contraseñas. En Cloudflare: `wrangler secret put DATA_ENCRYPTION_KEY`. Los valores en claro anteriores se siguen leyendo; solo los registros nuevos o editados se cifran.
- `BETTER_AUTH_SECRET`: si cambia, todas las sesiones activas se invalidan.
- `BREVO_API_KEY` y los IDs de Cloudflare: re-emitibles desde sus paneles.

## Monitoreo

Workflow: `.github/workflows/uptime.yml` (cada 15 min). Verifica que `https://gobussec.com/` responda 200 y que
`/api/health` devuelva `status: ok` y `database: connected`. Si falla, el workflow queda en rojo y GitHub envía correo a
quienes tengan el repositorio en *Watch → Custom → Workflows* (activarlo en la cuenta que debe recibir las alertas).
Como `/api/health` consulta la base, también evita la pausa por inactividad del plan gratuito de Supabase.
Para otro dominio, define la variable de repositorio `SITE_URL`.

Además, `wrangler.example.jsonc` ya activa *Workers Observability* (logs JSON con `level`/`event`, por ejemplo
`api_unhandled_error`, y trazas al 10 %). Los errores 500 se ven en Cloudflare → Workers → `gobuss-web` → Logs.

Limitaciones: GitHub puede retrasar los cron en horas de alta carga, y desactiva los workflows programados tras 60 días
sin actividad en el repositorio (se reactivan manualmente en la pestaña Actions).
