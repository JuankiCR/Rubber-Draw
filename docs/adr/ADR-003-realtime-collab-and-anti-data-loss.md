# ADR-003: Colaboración en tiempo real y prevención de pérdida de datos

- **Estado:** Aceptado
- **Fecha:** 2026-12-18

## Contexto
Una organización de ~10 usuarios necesita editar diagramas simultáneamente en tiempo real y desde múltiples dispositivos, evitando que dos pestañas o usuarios sobrescriban trabajo por accidente o pierdan cambios ante cortes de red. Además, la colaboración debe mantenerse independiente del BaaS elegido.

## Decisión
1. **Salas WebSocket en `apps/server` (`/ws/collab/:diagramId`):** Gestionar presencia, cursores (`onPointerUpdate`) y difusión de deltas en el BFF Fastify, autenticando con la cookie HttpOnly de sesión.
2. **Cursores efímeros:** Los movimientos de puntero se retransmiten en memoria; nunca se persisten en base de datos ni Storage.
3. **Reconciliación por elemento:** Intercambiar deltas incrementales fusionados con el criterio de Excalidraw `(version, versionNonce)` (en `packages/domain`). Aplicar actualizaciones remotas con `updateScene({ elements, collaborators, captureUpdate: CaptureUpdateAction.NEVER, animateTransforms })` para no contaminar el undo/redo local.
4. **Persistencia con protección anti-pérdida:**
   - Flush periódico con *debounce* (~2–3 s tras el último delta) y **flush forzado** al desconectarse el último editor de la sala.
   - Control de concurrencia optimista mediante `expectedRevision` en `DiagramRepository.saveSceneSnapshot`.
   - Buffer *dirty* en **IndexedDB** en el cliente para recuperar cambios no confirmados tras caídas de red o recargas.
   - Semántica de parche atómico al actualizar sub-elementos de un componente paramétrico (incrementando `version` y generando nuevo `versionNonce` únicamente en los elementos modificados).

## Consecuencias / Trade-offs
- **A favor:**
  - Baja latencia para cursores y edición concurrente sin saturar Appwrite ni acoplarse a `Realtime` específico de un BaaS.
  - Dos usuarios editando figuras distintas no se pisan entre sí.
  - Protección doble contra pérdida accidental (servidor con flush-on-empty + cliente con IndexedDB).
- **En contra / Trade-offs:**
  - El estado caliente de las salas vive en memoria del proceso `apps/server`; si en el futuro se requieren múltiples réplicas detrás de balanceador, habrá que introducir un `RealtimeBusPort` (ej. Redis pub/sub).
  - La edición simultánea del **mismo** elemento de texto usa *last-writer-wins* determinista por `(version, versionNonce)` en lugar de CRDT carácter-por-carácter.

## Alternativas descartadas
- **Usar Appwrite Realtime escribiendo cada cursor/movimiento en `TablesDB`:** Alto consumo de I/O, mayor latencia y no portable a Supabase/Firebase.
- **Integrar un servidor Yjs/CRDT completo desde v1:** Complejidad excesiva para el tamaño objetivo (~10 usuarios) cuando Excalidraw ya reconcilia elementos nativamente con `(version, versionNonce)`.
