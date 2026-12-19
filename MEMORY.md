# MEMORY — Rubber-Draw (máx. 15 líneas)

## Decisiones cerradas
- [FASE] Fase 3 + Polish UI completos (Docker/Dokploy, tema Light/Dark/System sincronizado, menús limpios, ErrorBoundary); listo para Dokploy o Fase 4.
- [ARQ] Contenedor único Dokploy: React+Vite SPA (`@excalidraw/excalidraw` wrapper) + BFF/WS Fastify; monorepo npm workspaces.
- [AUTH] Email+password (cookie HttpOnly); admin crea/aprueba (`pending`->`active`); `Workspace->Project->Diagram` + links RO; sin E2EE.
- [COLLAB] Salas WS agnósticas al BaaS reconcilian por `(version, versionNonce)` + `revision` optimista + cola offline IndexedDB.
- [COMP] Presets vía `LibraryRepository`; paramétricos v1 (Tabla, Móvil, Ventana web) con `customData`, IDs estables y tombstones.

## Errores previos y reglas anti-regresión
- [ERROR] PowerShell bloquea `npm.ps1`; usar `npm.cmd`/`npx.cmd`. Build ordenado (`domain`->`components`->`contracts`->adapters->`server`->`web`).
- [ERROR] `npm --workspace` corre en `apps/server`: cargar `.env` raíz con `process.loadEnvFile` (`main.ts` y `setup-cli.ts`).
- [ERROR] `node-appwrite` v22: `listRows` usa `.rows`; `fileId`<=36 chars; `getFileDownload` parsea JSON si `Content-Type` es JSON (usar `fetch` raw). `@fastify/websocket` `injectWS` exige `ws.terminate()`.
- [ERROR] Excalidraw `onChange` emite `appState.theme` previo al aplicar `props.theme` -> loop infinito; usar guarda síncrona en render (`awaitingCanvasThemeSyncRef`).
- [REGLA] Ocultar librería nativa con `.default-sidebar-trigger { display:none }`; quitar redes con `<MainMenu>`/`<WelcomeScreen>` propios. Máx 15 líneas aquí.
