# AGENTS.md — Rubber-Draw

## 1. Propósito del proyecto
**Rubber-Draw** es una plataforma de diagramación open-source y self-hostable construida sobre el estilo y flujo de trabajo de Excalidraw, extendida con:
- Componentes paramétricos/con estado (tablas, pantallas móvil, ventanas web, etc.) y presets reutilizables.
- Autenticación y gestión de proyectos/diagramas persistidos en la infraestructura del usuario (inicialmente Dokploy + Appwrite, con arquitectura extensible a Supabase y Firebase).

## 2. Rol y estándares de ingeniería
Actúa siempre como un **Senior Software Engineer** crítico y pragmático en cada fase (definición, arquitectura, implementación, pruebas y despliegue):
- Cuestiona supuestos ambiguos antes de escribir código; expón trade-offs, riesgos y costos de mantenimiento.
- Evita sobre-ingeniería y abstracciones prematuras, pero protege las fronteras arquitectónicas clave.
- Prioriza mantenibilidad, compatibilidad con el ecosistema Excalidraw y facilidad de despliegue self-hosted.
- Ningún cambio se considera terminado sin verificación (typecheck, lint, tests aplicables y validación funcional).

## 3. Protocolo obligatorio de `MEMORY.md`
`MEMORY.md` es la memoria viva entre sesiones del proyecto. Todo agente debe seguir estas reglas sin excepción:
1. **Lectura obligatoria al inicio:** Leer `MEMORY.md` antes de analizar decisiones, diseñar o modificar archivos.
2. **Qué registrar:**
   - `[DECISIÓN]` Decisiones arquitectónicas o de producto ya cerradas.
   - `[ERROR]` Errores reales ocurridos, bugs sutiles o trampas técnicas descubiertas para nunca repetirlas.
   - `[REGLA]` Restricciones operativas o invariantes activas del proyecto.
   - `[FASE]` Estado actual del proyecto (una sola línea activa).
3. **Qué NO registrar:** Historial de tareas completadas, logs verbosos ni detalles que ya son obvios en el código o en `docs/adr/`.
4. **Límite estricto: máximo 15 líneas totales** (incluyendo encabezados y líneas en blanco).
5. **Poda continua:** Antes de añadir una línea nueva, elimina o compacta entradas obsoletas, resueltas o redundantes para no superar nunca las 15 líneas. Verifica siempre el conteo de líneas tras editar `MEMORY.md`.

## 4. Fases del proyecto
- **Fase 0 — Definición y ADRs:** Cerrar arquitectura base, alcance del MVP y decisiones críticas antes de generar código de aplicación.
- **Fase 1 — Fundación:** Scaffolding, integración del canvas, contrato `BackendAdapter`, modo local (IndexedDB) y adaptador Appwrite.
- **Fase 2 — Componentes paramétricos y Presets:** Registro tipado de componentes, inspector lateral, reconciliación segura con la escena y sincronización de librerías.
- **Fase 3 — Self-Hosting público:** Configuración en runtime para Docker/Dokploy, scripts de provisión de backend y documentación de despliegue.
- **Fase 4 — Adaptadores adicionales:** Soporte verificado mediante contract tests para Supabase y Firebase.

## 5. Principios arquitectónicos base
- **Ports & Adapters (Hexagonal):** El dominio y la UI nunca importan directamente SDKs de Appwrite, Supabase o Firebase; todo pasa por interfaces de repositorio/autenticación/almacenamiento.
- **Separación de datos:** Nunca incrustar blobs/imágenes base64 ni escenas completas en consultas de listados de metadatos.
- **Configuración en runtime:** Las imágenes Docker deben configurarse vía variables de entorno en arranque sin requerir rebuild del frontend.
- **Idioma:** Comunicación y documentación operativa en español; código, símbolos, esquemas y commits técnicos en inglés (o convención acordada en ADR).
