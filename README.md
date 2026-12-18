# Rubber-Draw

Plataforma de diagramación **open-source y self-hostable** construida como wrapper sobre [`@excalidraw/excalidraw`](https://github.com/excalidraw/excalidraw), extendida con:

- **Componentes paramétricos con estado** (Tabla, Pantalla móvil, Ventana web) e **Inspector lateral `<Sidebar>`** con reconciliación bidireccional que preserva texto editado a mano en el canvas, posición arrastrada y flechas enlazadas (`boundElements`).
- **Presets compartidos por workspace** y librerías sincronizadas por usuario.
- **Colaboración en tiempo real** vía WebSockets (cursores efímeros, reconciliación `(version, versionNonce)`, *flush-on-empty* y buffer *dirty* en IndexedDB para no perder cambios).
- **Gobernanza para equipos pequeños/medianos:** workspaces personales y de organización, proyectos, diagramas privados/compartidos, permisos R/W explícitos, aprobación manual de cuentas por admin y enlaces públicos de solo lectura revocables (`/share/:token`).
- **Arquitectura hexagonal agnóstica al BaaS:** el frontend y el core nunca importan SDKs de Appwrite, Supabase ni Firebase. Incluye adaptadores **Local** y **Appwrite 2.0 (`TablesDB`)** listos para producción, con suite compartida de *contract tests* para añadir Supabase o Firebase sin tocar la UI ni el dominio.

---

## Arquitectura del monorepo

| Paquete / App | Responsabilidad |
|---|---|
| `packages/domain` | Entidades, evaluador ACL, contratos `BackendAdapter` y reconciliador `(version, versionNonce)`. |
| `packages/components` | Registro versionado de componentes paramétricos (`table`, `mobile_screen`, `web_window`) y reconciliador bidireccional. |
| `packages/adapter-contracts` | Suite Vitest compartida que todo adaptador de backend debe aprobar. |
| `packages/adapter-local` | Persistencia local en filesystem JSON + blobs (ideal para dev, CI y uso personal). |
| `packages/adapter-appwrite` | Adaptador para **Appwrite 2.0** (`TablesDB`, `Storage`, `Users`, `Account`) + CLI idempotente de provisión. |
| `apps/server` | Contenedor único **Fastify 5** (SPA estática + BFF REST `/api/*` + salas WebSocket `/ws/collab/:diagramId`). |
| `apps/web` | SPA **React 18 + TypeScript + Vite** envolviendo `@excalidraw/excalidraw` con IndexedDB offline. |

Más detalles en [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) y los registros en `docs/adr/`.

---

## Inicio rápido en desarrollo local

Requisitos: **Node.js 24 LTS** (o compatible >= 22) y npm.

```bash
npm install
cp .env.example .env
```

*(En Windows PowerShell con ExecutionPolicy restringida, usa `npm.cmd` y `npx.cmd`.)*

Si vas a usar **Appwrite 2.0**, completa `APPWRITE_*` en `.env` y ejecuta una sola vez:

```bash
npm run appwrite:setup
```

Levanta el backend y el frontend en dos terminales:

```bash
# Terminal 1 (BFF + WebSocket en http://localhost:3000)
npm run dev:server

# Terminal 2 (SPA Vite en http://localhost:5173 con proxy a /api y /ws)
npm run dev:web
```

`apps/server` y `appwrite:setup` cargan automáticamente el `.env` de la raíz sin sobrescribir variables ya definidas en el entorno del sistema.

---

## Despliegue en Dokploy / Docker

Rubber-Draw se despliega en **un solo contenedor Docker** configurable totalmente en runtime.

Consulta la guía completa paso a paso en [docs/DEPLOY-DOKPLOY.md](docs/DEPLOY-DOKPLOY.md).

```bash
docker compose up -d --build
```

---

## Verificación y tests

```bash
npm run build
npm run typecheck
npm test
```

Para ejecutar los *contract tests* en vivo contra una instancia de pruebas de Appwrite 2.0, define `APPWRITE_TEST_ENDPOINT`, `APPWRITE_TEST_PROJECT_ID` y `APPWRITE_TEST_API_KEY` antes de correr `npm test`.

---

## Añadir nuevos adaptadores (Supabase / Firebase)

1. Crea un paquete `packages/adapter-<nombre>` que implemente `BackendAdapter` de `@rubber-draw/domain`.
2. Ejecuta `runBackendAdapterContractTests` desde `@rubber-draw/adapter-contracts` para garantizar paridad funcional.
3. Registra el nuevo proveedor únicamente en `apps/server/src/adapter-factory.ts`.

---

## Licencia y créditos

Distribuido bajo licencia [MIT](LICENSE). Construido sobre [`@excalidraw/excalidraw`](https://github.com/excalidraw/excalidraw) (licencia MIT).
