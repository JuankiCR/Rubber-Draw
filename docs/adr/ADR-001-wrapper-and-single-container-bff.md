# ADR-001: Wrapper sobre `@excalidraw/excalidraw` y contenedor único BFF/WS

- **Estado:** Aceptado
- **Fecha:** 2026-12-18

## Contexto
Rubber-Draw necesita el estilo, atajos y compatibilidad de archivos de Excalidraw, más componentes paramétricos, gestión de cuentas/aprobación admin, enlaces públicos seguros y colaboración en tiempo real en una instancia self-hosted de Dokploy (~10 usuarios).

Las dos decisiones estructurales acopladas eran:
1. Mantener un fork completo del monorepo de Excalidraw vs. consumir `@excalidraw/excalidraw` como dependencia (wrapper).
2. Servir una SPA estática hablando directo con el BaaS (+ Cloud Functions específicas por proveedor) vs. un servidor propio ligero.

## Decisión
1. **Wrapper sobre `@excalidraw/excalidraw` (sin fork):** Integrar el editor usando sus APIs públicas (`customData`, `groupIds`, `frameId`, `boundElements`, `convertToExcalidrawElements`, `updateScene`, `<Sidebar>`, `renderTopRightUI`, `updateLibrary`/`onLibraryChange`, `addFiles`, `serializeAsJSON`).
2. **Contenedor único en Dokploy (`apps/server`):** Ejecutar un proceso Node 24 LTS + TypeScript con **Fastify** (`@fastify/websocket`, `@fastify/cookie`, `@fastify/static`) que sirve la SPA compilada (React + TypeScript + Vite), el BFF REST (`/api/*`) y las salas WebSocket (`/ws/collab/:diagramId`).

## Consecuencias / Trade-offs
- **A favor:**
  - Actualizaciones de Excalidraw manejables sin conflictos de rebase.
  - Compatibilidad nativa de exportación/importación `.excalidraw`, PNG y SVG.
  - El navegador nunca importa SDKs de BaaS ni expone API keys; las operaciones admin, ACLs y enlaces públicos viven en un único gateway seguro.
  - Configuración en runtime natural en Dokploy sin reconstruir imágenes por variable `VITE_*`.
  - Colaboración en tiempo real independiente del BaaS y sin Cloud Functions que duplicar entre Appwrite, Supabase y Firebase.
- **En contra / Trade-offs:**
  - Los componentes paramétricos deben compilarse a primitivas nativas de Excalidraw en lugar de widgets DOM/canvas custom.
  - En vez de una imagen estática Nginx pura, el contenedor corre un proceso Node.js ligero (adecuado para ~10–500 usuarios; escalado horizontal futuro requerirá un `RealtimeBusPort` sobre Redis).

## Alternativas descartadas
- **Fork del monorepo de Excalidraw:** Costo de mantenimiento continuo insostenible para un proyecto pequeño.
- **SPA estática + Cloud Functions por BaaS:** Obliga a mantener tres implementaciones divergentes de admin, enlaces públicos y realtime (Appwrite/Supabase/Firebase) y complica el despliegue self-hosted.
