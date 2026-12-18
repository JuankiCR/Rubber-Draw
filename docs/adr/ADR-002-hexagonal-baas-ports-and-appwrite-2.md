# ADR-002: Puertos hexagonales agnósticos al BaaS y adaptador Appwrite 2.0

- **Estado:** Aceptado
- **Fecha:** 2026-12-18

## Contexto
El proyecto debe permitir que cualquier usuario self-hostee Rubber-Draw conectando su propio backend (inicialmente Appwrite 2.0 en Dokploy, y en el futuro Supabase o Firebase). Intentar implementar los tres proveedores simultáneamente en v1 dispersa el esfuerzo y mezcla detalles propietarios dentro del dominio.

## Decisión
1. **Arquitectura Hexagonal (Ports & Adapters):** Definir el contrato único `BackendAdapter` en `packages/domain` (`AuthPort`, `AdminUserPort`, `WorkspaceRepository`, `ProjectRepository`, `DiagramRepository`, `LibraryRepository`, `BlobStoragePort`). Ningún paquete de dominio, UI o servidor importa SDKs BaaS fuera de `packages/adapter-*`.
2. **Contract Tests obligatorios:** Mantener en `packages/adapter-contracts` una suite Vitest reutilizable que todo adaptador debe pasar.
3. **Alcance v1:** Entregar **`adapter-local`** (filesystem JSON para dev/CI/uso local) y **`adapter-appwrite`** (para **Appwrite 2.0**). Dejar Supabase y Firebase para Fase 4.
4. **Estándar Appwrite 2.0:**
   - Usar `node-appwrite` con **`TablesDB`** (evitando la clase deprecada `Databases`).
   - Usar tipos de columna explícitos (`varchar` para campos cortos indexados, `text`/`mediumtext` fuera de página; evitando el tipo heredado `string`).
   - Separar metadatos (`diagrams`), payloads JSON (`scenes` bucket) y binarios deduplicados por `fileId` (`assets` bucket).
   - Proveer un CLI idempotente de inicialización (`setup`) para crear base de datos, tablas, índices y buckets automáticamente.

## Consecuencias / Trade-offs
- **A favor:**
  - Agregar Supabase o Firebase en Fase 4 es implementar un paquete `adapter-*` nuevo y pasar los contract tests, sin tocar UI ni dominio.
  - Consultas de listados ligeras y rápidas (cero base64 incrustado).
  - Menor riesgo de errores de configuración manual en Appwrite gracias al script idempotente.
- **En contra / Trade-offs:**
  - Las capacidades expuestas por el core se limitan al común denominador modelado en los puertos hexagonales (las optimizaciones específicas quedan encapsuladas dentro de cada adaptador).
  - Requiere mantener actualizada la suite de contract tests al evolucionar el dominio.

## Alternativas descartadas
- **Implementar Appwrite + Supabase + Firebase en v1:** Sobre-alcance con divergencias fuertes en auth, RLS/permisos y provisión de esquemas.
- **Acoplar `apps/server` directamente al SDK de Appwrite:** Rompe el objetivo de portabilidad open-source.
