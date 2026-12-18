# ADR-005: Autenticación, workspaces, ACL y compartición sin E2EE

- **Estado:** Aceptado
- **Fecha:** 2026-12-18

## Contexto
El despliegue objetivo atiende a una organización de ~10 usuarios que necesita proyectos privados y compartidos, permisos de lectura/escritura por diagrama, enlaces públicos de solo lectura, creación/aprobación de cuentas por un administrador y simplicidad operativa (sin necesidad de OAuth ni cifrado E2EE en v1).

## Decisión
1. **Autenticación email + contraseña vía BFF:** Sin OAuth (Google/GitHub) en v1. El servidor gestiona sesiones usando cookies **`HttpOnly` + `SameSite=Lax|Strict` + `Secure` (en HTTPS)**.
2. **Bootstrap del primer admin y aprobación manual:**
   - Variables de entorno `BOOTSTRAP_ADMIN_EMAIL` y `BOOTSTRAP_ADMIN_PASSWORD` aseguran de forma idempotente la existencia del primer admin al arrancar.
   - El admin puede crear cuentas directamente (`active`) o aprobar/desactivar registros manuales cuando `ALLOW_SELF_SIGNUP=true`.
   - Toda cuenta en estado `pending` o `disabled` queda bloqueada con `403` en endpoints de datos y WebSocket (solo `GET /api/auth/me` expone su estado).
3. **Jerarquía y ACL:**
   - Jerarquía: `Workspace (personal | organization)` → `Project` → `Diagram`.
   - Roles de workspace: `owner`, `editor`, `viewer`.
   - Concesiones puntuales por diagrama (`diagram_grants`): `read` o `write`.
   - Enlaces públicos de solo lectura revocables mediante `shareToken` servidos únicamente por el gateway `/api/public/diagrams/:token` (manteniendo privados los buckets y tablas subyacentes).
4. **Sin E2EE en v1:** Confiar en HTTPS en Dokploy + ACL en servidor.

## Consecuencias / Trade-offs
- **A favor:**
  - Protege instancias privadas contra registros no autorizados.
  - Simplifica enormemente miniaturas, compartición organizacional, enlaces públicos y recuperación de contraseñas.
  - Mantiene las sesiones seguras fuera del alcance de scripts en `localStorage`.
- **En contra / Trade-offs:**
  - Quien administra el servidor/BaaS puede inspeccionar técnicamente los diagramas (aceptable para uso interno self-hosted en infraestructura propia).
  - La recuperación de contraseña automatizada por email requiere configurar SMTP/mensajería en una iteración posterior (en v1 el admin puede asistir el restablecimiento).

## Alternativas descartadas
- **OAuth externo desde v1:** Añade configuración de callbacks/proveedores innecesaria para el caso de uso actual.
- **Cifrado E2EE en cliente:** Bloquea miniaturas server-side, complica enlaces públicos/workspaces y encarece la recuperación de cuentas sin aportar valor proporcional en este despliegue self-hosted.
- **Permisos `Role.any()` en tablas/buckets del BaaS:** Riesgo alto de exposición accidental de diagramas privados.
