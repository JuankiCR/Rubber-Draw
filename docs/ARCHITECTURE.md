# Arquitectura — Rubber-Draw

## 1. Resumen del sistema y objetivos
**Rubber-Draw** es una plataforma de diagramación open-source y self-hostable construida sobre `@excalidraw/excalidraw` como wrapper (sin fork del monorepo). Está diseñada para organizaciones pequeñas/medianas (~10+ usuarios concurrentes) desplegadas en Dokploy, con:

- **Componentes paramétricos con estado** (Tabla, Pantalla móvil, Ventana web en v1) compilados a primitivas nativas de Excalidraw con reconciliación segura.
- **Presets estáticos sincronizados** mediante `LibraryItems` persistidos por usuario o workspace.
- **Colaboración en tiempo real** agnóstica al proveedor de base de datos, con prevención de pérdida de datos y buffer offline en IndexedDB.
- **Persistencia intercambiable (Hexagonal / Ports & Adapters):** soporte inicial para **Local** y **Appwrite 2.0**, diseñado para añadir Supabase y Firebase en Fase 4 sin modificar el core ni la UI.
- **Gobernanza y compartición:** workspaces privados/de organización, permisos R/W por diagrama, aprobación manual de usuarios por un administrador y enlaces públicos de solo lectura revocables.

---

## 2. Diagrama de arquitectura

```mermaid
flowchart LR
    subgraph Browser["Navegador del usuario"]
        SPA["React + TS + Vite SPA"]
        Canvas["Excalidraw Wrapper y Sidebar Inspector"]
        IDB["IndexedDB (buffer dirty offline)"]
        SPA --- Canvas
        SPA --- IDB
    end

    subgraph Container["Contenedor Único en Dokploy (apps/server - Fastify / Node 24)"]
        Static["Servidor estático SPA"]
        API["BFF REST (/api/*)"]
        WS["Salas WebSocket (/ws/collab/:diagramId)"]
        ACL["ACL Policy Engine"]
        Ports["Puertos Hexagonales (BackendAdapter)"]
        API --> ACL
        WS --> ACL
        ACL --> Ports
    end

    subgraph Adapters["Adaptadores intercambiables"]
        Local["adapter-local (filesystem JSON)"]
        Appwrite["adapter-appwrite (Appwrite 2.0 TablesDB + Storage + Users)"]
        Future["Futuro: adapter-supabase / adapter-firebase"]
    end

    SPA -- "HTTPS + cookie HttpOnly" --> API
    SPA -- "WSS (cursores y deltas)" --> WS
    SPA -- "Assets / HTML" --> Static
    Ports --> Local
    Ports --> Appwrite
    Ports -. "Fase 4" .-> Future
```

> El navegador **nunca** importa SDKs de Appwrite, Supabase ni Firebase. Toda comunicación de persistencia, autenticación, administración y tiempo real pasa por `apps/server`.

---

## 3. Estructura del monorepo (`npm workspaces`, Node 24 LTS)

| Paquete / App | Responsabilidad | Restricción de dependencias |
|---|---|---|
| `packages/domain` | Entidades de dominio, evaluador de ACL, interfaces de puerto (`BackendAdapter`) y utilidades puras de reconciliación de elementos Excalidraw. | Sin dependencias de HTTP, React ni SDKs BaaS. |
| `packages/components` | Registro versionado de componentes paramétricos (`ComponentDefinition`), esquemas Zod de `props`, generador de IDs de slot estables y reconciliador bidireccional (Tabla, Móvil, Ventana web). | Solo `zod`, tipos de `domain` y contratos de Excalidraw. |
| `packages/adapter-contracts` | Suite compartida de contract tests en Vitest que **todo** adaptador de backend debe aprobar antes de declararse soportado. | Consume únicamente `packages/domain` y Vitest. |
| `packages/adapter-local` | Adaptador sobre sistema de archivos/JSON para desarrollo sin configuración, CI y despliegue self-hosted exclusivamente local. | Implementa `BackendAdapter`. |
| `packages/adapter-appwrite` | Adaptador para Appwrite 2.0 (`node-appwrite` usando `TablesDB`, `Storage`, `Users`, `Account`) + CLI idempotente de provisión de esquema. | Implementa `BackendAdapter`. |
| `apps/server` | Servidor Fastify único (`@fastify/websocket`, `@fastify/cookie`, `@fastify/static`) con BFF `/api/*`, salas collab `/ws/collab/:diagramId` y servicio de la SPA. | No importa SDKs BaaS directamente; instancia el adaptador vía `BACKEND_PROVIDER`. |
| `apps/web` | Aplicación React + TypeScript + Vite que envuelve `@excalidraw/excalidraw`, panel de proyectos/admin, inspector `<Sidebar>` y cola offline en IndexedDB. | Cero imports de `appwrite`, `supabase` o `firebase`. |

---

## 4. Puertos hexagonales (`BackendAdapter`)

Todos los adaptadores implementan una única fachada `BackendAdapter` definida en `packages/domain`:

| Puerto | Operaciones principales |
|---|---|
| `AuthPort` | `register`, `login`, `logout`, `getSessionUser` |
| `AdminUserPort` | `createUser`, `listUsers`, `setUserStatus`, `setUserRole` |
| `WorkspaceRepository` | `create`, `listForUser`, `getById`, `addMember`, `updateMemberRole`, `removeMember` |
| `ProjectRepository` | `create`, `listByWorkspace`, `update`, `delete` |
| `DiagramRepository` | `create`, `listByProject`, `getMetadata`, `updateMetadata`, `saveSceneSnapshot` (con `expectedRevision` optimista), `getSceneSnapshot`, `delete`, `listGrants`, `upsertGrant`, `removeGrant`, `setShareToken`, `getByShareToken` |
| `LibraryRepository` | `getLibrary`, `saveLibrary` (ámbito usuario o workspace) |
| `BlobStoragePort` | `putBlob`, `getBlob`, `deleteBlob` (imágenes deduplicadas y miniaturas) |

Cualquier adaptador futuro (`adapter-supabase`, `adapter-firebase`) se conecta implementando estos puertos y pasando la suite de `packages/adapter-contracts`.

---

## 5. Modelo de datos separado y mapeo en Appwrite 2.0

Para evitar respuestas lentas en listados y nunca incrustar blobs base64 en documentos de metadatos, los datos se dividen en tres capas: metadatos ligeros, payload JSON de escena y activos binarios deduplicados.

> **Regla específica de Appwrite 2.0:** Utilizar exclusivamente la API **`TablesDB`** (no la clase deprecada `Databases`) y tipos de columna explícitos (`varchar` para campos cortos indexables, `text`/`mediumtext` fuera de página; no usar el tipo heredado `string`).

### Tablas (`TablesDB`)

| Tabla | Campos clave | Índices / Notas |
|---|---|---|
| `users_profile` | `userId`, `email`, `displayName`, `role` (`admin\|member`), `status` (`pending\|active\|disabled`), `createdAt` | Único por `userId` y `email`; `varchar` para campos indexables. |
| `workspaces` | `name`, `kind` (`personal\|organization`), `ownerUserId`, `createdAt` | Listado rápido por pertenencia. |
| `workspace_members` | `workspaceId`, `userId`, `role` (`owner\|editor\|viewer`), `joinedAt` | Único compuesto `(workspaceId, userId)`. |
| `projects` | `workspaceId`, `name`, `description` (`text`), `createdBy`, `updatedAt` | Índice por `workspaceId`. |
| `diagrams` | `projectId`, `workspaceId`, `title`, `revision` (entero), `sceneBlobId`, `thumbnailBlobId`, `visibility` (`private\|workspace\|public_link`), `shareToken` (nullable), `updatedBy`, `updatedAt` | Sin payload de escena ni imágenes; índice por `projectId` y único parcial por `shareToken`. |
| `diagram_grants` | `diagramId`, `userId`, `permission` (`read\|write`), `grantedBy`, `createdAt` | Único compuesto `(diagramId, userId)`. |
| `libraries` | `scope` (`user\|workspace`), `scopeId`, `blobId`, `revision`, `updatedAt` | Único compuesto `(scope, scopeId)`. |

### Buckets (`Storage`)

| Bucket | Contenido | Regla |
|---|---|---|
| `scenes` | Payloads JSON de escenas (`serializeAsJSON`) y librerías serializadas. | Solo lectura/escritura vía BFF; nunca `Role.any()` en el bucket. |
| `assets` | Imágenes del canvas deduplicadas por `fileId` y miniaturas PNG/WebP. | Acceso autenticado o proxy vía `/api/public/diagrams/:token/assets/:fileId`. |

---

## 6. Control de acceso (ACL) y gobernanza

### Puerta de usuarios pendientes (`pending` / `disabled`)
- Al registrarse manualmente (cuando `ALLOW_SELF_SIGNUP=true`), el perfil se crea con `status = "pending"`.
- Usuarios en `pending` o `disabled` reciben **`403 Forbidden`** en todos los endpoints de workspaces, proyectos, diagramas y WebSocket. Solo `GET /api/auth/me` responde con su estado para mostrar la pantalla de espera de aprobación.
- El administrador crea cuentas activas directamente o aprueba/desactiva cuentas pendientes desde el panel de administración.

### Jerarquía y resolución de permisos
Jerarquía: `Workspace (personal|organization)` → `Project` → `Diagram`.

Orden de evaluación de permiso efectivo para un diagrama:
1. **`admin` global o `owner` del workspace:** control total (`manage`).
2. **Concesión explícita (`diagram_grants`):** `write` o `read` (permite compartir un diagrama puntual dentro o fuera de un rol base).
3. **Rol en `workspace_members`:** `owner` → `manage`, `editor` → `write`, `viewer` → `read`.
4. **Enlace público (`shareToken`):** acceso anónimo de solo lectura únicamente a través de `GET /api/public/diagrams/:token` (revocable regenerando o eliminando el token).
5. **En cualquier otro caso:** denegado (`403` / `404` según contexto para evitar enumeración).

---

## 7. Colaboración en tiempo real y anti-pérdida de datos

1. **Salas WebSocket por diagrama (`/ws/collab/:diagramId`):**
   - Autenticación mediante cookie HttpOnly del BFF (un visitante con `shareToken` solo puede suscribirse en modo solo lectura si se habilita, nunca emitir escrituras).
   - Validación de permisos antes de aceptar el upgrade del WebSocket.
2. **Cursores y presencia efímera:**
   - Los eventos de puntero (`onPointerUpdate`) y selección se retransmiten en memoria entre participantes de la sala; **jamás** se escriben en base de datos.
3. **Reconciliación de elementos:**
   - Los deltas incrementales se fusionan mediante el algoritmo nativo de Excalidraw basado en `(version, versionNonce)` (en empate gana el menor/mayor determinista según la regla compartida en `packages/domain`).
   - En el cliente, los cambios remotos se aplican con `updateScene({ elements, collaborators, captureUpdate: CaptureUpdateAction.NEVER, animateTransforms })` para no contaminar el historial local de undo/redo.
4. **Persistencia segura y recuperación offline:**
   - El servidor mantiene la escena activa de la sala y realiza flush con *debounce* (~2–3 s tras el último cambio) y un **flush forzado** cuando se desconecta el último editor.
   - Cada guardado valida `expectedRevision` (bloqueo optimista) contra `DiagramRepository.saveSceneSnapshot`; si ocurre conflicto externo, el servidor recarga y reconcilia antes de confirmar.
   - En el cliente, cada cambio local se marca en un buffer *dirty* en **IndexedDB** para recuperar trabajo no enviado si se corta la red o se recarga la pestaña.

---

## 8. Configuración en runtime para Dokploy (contenedor único)

Al servir la SPA desde `apps/server`, **todas** las variables se leen en runtime al arrancar el contenedor (sin reconstruir la imagen Docker).

| Variable | Requerida | Descripción |
|---|---|---|
| `PORT` | No (`3000`) | Puerto HTTP/WS escuchado por Fastify. |
| `NODE_ENV` | No (`production`) | Modo de ejecución (`development\|production`). |
| `BACKEND_PROVIDER` | Sí (`local\|appwrite`) | Adaptador activo cargado al iniciar el servidor. |
| `APP_ORIGIN` | Sí | Origen público permitido para cookies y CORS/WS (ej. `https://draw.midominio.com`). |
| `COOKIE_SECURE` | No (`true`) | Marca `Secure` en la cookie de sesión HttpOnly (`false` solo en localhost HTTP). |
| `BOOTSTRAP_ADMIN_EMAIL` | Recomendada | Email del primer usuario administrador creado de forma idempotente al arrancar. |
| `BOOTSTRAP_ADMIN_PASSWORD` | Recomendada | Contraseña inicial del admin (rotar tras primer ingreso). |
| `ALLOW_SELF_SIGNUP` | No (`false`) | Permite registro manual que queda en estado `pending` hasta aprobación admin. |
| `APPWRITE_ENDPOINT` | Si `appwrite` | URL base del API de Appwrite 2.0 (ej. `https://appwrite.midominio.com/v1`). |
| `APPWRITE_PROJECT_ID` | Si `appwrite` | ID del proyecto en Appwrite. |
| `APPWRITE_API_KEY` | Si `appwrite` | API key de servidor con permisos mínimos para `TablesDB`, `Storage` y `Users`. |
| `APPWRITE_DATABASE_ID` | Si `appwrite` | ID de la base de datos en `TablesDB`. |
| `APPWRITE_BUCKET_SCENES_ID` | Si `appwrite` | ID del bucket para JSON de escenas y librerías. |
| `APPWRITE_BUCKET_ASSETS_ID` | Si `appwrite` | ID del bucket para imágenes deduplicadas y miniaturas. |
