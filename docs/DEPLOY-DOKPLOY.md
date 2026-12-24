# Guía de despliegue en Dokploy + Appwrite 2.0

Rubber-Draw se empaqueta como un **único contenedor Docker** (Node 24 Alpine) que sirve simultáneamente:
- la SPA compilada (`apps/web/dist`),
- el BFF REST (`/api/*`),
- las salas de colaboración WebSocket (`/ws/collab/:diagramId`).

Todas las variables de entorno se leen en **runtime** al arrancar el contenedor, sin necesidad de reconstruir la imagen.

---

## 1. Requisitos previos
- Un servidor con **Dokploy** y proxy reverso Traefik con HTTPS activo (necesario para cookies `Secure` y `wss://`).
- **Opción A (recomendada para equipos):** una instancia de **Appwrite 2.0**.
- **Opción B (solo local/rápida):** volumen persistente `/data` con `BACKEND_PROVIDER=local`.

---

## 2. Preparar el proyecto y la API Key en Appwrite 2.0
1. Crea un proyecto nuevo en tu consola de Appwrite 2.0 (ej. `rubber-draw`) y anota el **`Project ID`**.
2. En **Auth → Settings**, mantén habilitado el método **Email/Password**.
3. En **Overview → Integrations → API Keys**, crea una clave de servidor (`rubber-draw-server`) con los permisos necesarios para `TablesDB`, `Storage` y `Users`:
   - `databases.read`, `databases.write`
   - `tables.read`, `tables.write` (o `collections.*` según etiqueta de consola)
   - `columns.read`, `columns.write` (o `attributes.*`)
   - `indexes.read`, `indexes.write`
   - `rows.read`, `rows.write` (o `documents.*`)
   - `buckets.read`, `buckets.write`
   - `files.read`, `files.write`
   - `users.read`, `users.write`
   - `sessions.write`

> **Nota de seguridad:** Con `APPWRITE_AUTO_SETUP=true`, Rubber-Draw crea de forma **idempotente** la base de datos `TablesDB`, las 7 tablas con columnas explícitas (`varchar`, `text`, `integer`, `datetime`, `enum`), índices y los buckets `scenes` y `assets` al arrancar. Tras el primer arranque exitoso, puedes cambiar `APPWRITE_AUTO_SETUP=false` y opcionalmente reducir los scopes de esquema de la API Key.

---

## 3. Desplegar en Dokploy (Build con `Dockerfile`)
1. En Dokploy, crea una aplicación nueva (**Application → Git** o **Docker**) apuntando al repositorio de Rubber-Draw.
2. **Build Type:** `Dockerfile` (usa el `Dockerfile` de la raíz).
3. **Port:** `3000`.
4. **Environment Variables** (pestaña *Environment*):

```env
NODE_ENV=production
PORT=3000
APP_NAME=Rubber Draw
APP_ORIGIN=https://draw.midominio.com
COOKIE_SECURE=auto

BACKEND_PROVIDER=appwrite
APPWRITE_AUTO_SETUP=true
APPWRITE_ENDPOINT=https://appwrite.midominio.com/v1
APPWRITE_PROJECT_ID=tu_project_id
APPWRITE_API_KEY=tu_api_key_secreta
APPWRITE_DATABASE_ID=rubber_draw
APPWRITE_BUCKET_SCENES_ID=scenes
APPWRITE_BUCKET_ASSETS_ID=assets

ALLOW_SELF_SIGNUP=false
BOOTSTRAP_ADMIN_EMAIL=admin@midominio.com
BOOTSTRAP_ADMIN_PASSWORD=CambiaEstaPasswordSegura123!

# Opcional: Integración BOFFICE (SSO + S2S + iframe embeds)
INTEGRATION_SHARED_SECRET=clave_aleatoria_larga_32_bytes
EMBED_ALLOWED_ORIGINS=https://panel.midominio.com
```

*(Si usas `BACKEND_PROVIDER=local`, omite las variables `APPWRITE_*` y monta un volumen persistente en `/data` desde la pestaña **Mounts** de Dokploy).*

5. **Domains:** añade `draw.midominio.com` con **HTTPS (Let's Encrypt)** y puerto interno `3000`. Traefik enruta automáticamente las conexiones **WebSocket (`wss://`)** para `/ws/collab/:diagramId`.
6. Pulsa **Deploy** y verifica el healthcheck en:
   `https://draw.midominio.com/api/health`
   Debe responder `{"ok":true,"provider":"appwrite","backendOk":true}`.

---

## 4. Despliegue alternativo con `docker-compose.yml`
Desde Dokploy (**Compose**) o cualquier VPS con Docker:

```bash
cp .env.example .env
# Edita .env con tus valores de producción
docker compose up -d --build
```

---

## 5. Checklist de seguridad post-despliegue
- [ ] Entra con `BOOTSTRAP_ADMIN_EMAIL` y confirma acceso al **Panel Admin**.
- [ ] Cambia o elimina `BOOTSTRAP_ADMIN_PASSWORD` del panel de variables si ya creaste tu cuenta admin definitiva.
- [ ] Mantén `ALLOW_SELF_SIGNUP=false` si solo el administrador debe crear cuentas, o `true` si deseas recibir solicitudes que quedan en estado `pending` hasta tu aprobación.
- [ ] Si tus usuarios trabajan desde otro dominio/subdominio, lista orígenes separados por coma en `APP_ORIGIN` (ej. `https://draw.midominio.com,https://staging.midominio.com`).
- [ ] Programa respaldos periódicos de tu instancia Appwrite (o del volumen `/data` si usas el modo local).
