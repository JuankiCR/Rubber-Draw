# ADR-004: Componentes paramétricos versionados y presets sincronizados

- **Estado:** Aceptado
- **Fecha:** 2026-12-18

## Contexto
Rubber-Draw busca agilizar la creación de diagramas repitiendo menos trabajo manual: guardar presets de figuras y generar componentes con estados y campos editables (tablas, pantallas móviles, ventanas web). El principal riesgo técnico es el problema *split-brain*: regenerar un componente desde cero borra texto editado a mano en el canvas y rompe flechas enlazadas (`boundElements`).

## Decisión
1. **Separación clara entre Presets estáticos y Componentes paramétricos:**
   - **Presets estáticos:** Reutilizar el formato `LibraryItems` nativo de Excalidraw (`updateLibrary` / `onLibraryChange`), sincronizándolos en backend por usuario o workspace a través de `LibraryRepository`.
   - **Componentes paramétricos:** Crear `packages/components` con un registro tipado y versionado de `ComponentDefinition` (`componentType`, `schemaVersion`, `instanceId`, `props` validados con Zod) almacenado en `element.customData.rubberComponent`.
2. **IDs de slot estables y reconciliación bidireccional:**
   - Cada sub-elemento generado recibe un identificador de slot estable (`<instanceId>:<slotKey>`), manteniendo `groupIds` y `boundElements`.
   - Antes de aplicar un cambio desde el `<Sidebar>` Inspector, el reconciliador **lee primero** el texto y estado actual en el canvas para preservar ediciones manuales y conservar IDs de elementos existentes (evitando romper flechas conectadas).
3. **Catálogo MVP de Fase 2:** Tres componentes bien terminados:
   - **Tabla** (filas/columnas, encabezados, textos por celda, estilos).
   - **Pantalla móvil** (marco, variante clara/oscura, barras de estado/navegación opcionales, título y bloques).
   - **Ventana web** (barra de título/URL editable, controles, variantes de estado/layout).

## Consecuencias / Trade-offs
- **A favor:**
  - Exportación limpia a `.excalidraw`, PNG y SVG porque el resultado en escena son elementos nativos estándar.
  - Esquema versionado (`schemaVersion`) permite migrar instancias antiguas sin romper diagramas guardados.
  - Sin pérdida de texto ni flechas al cambiar propiedades desde el inspector.
- **En contra / Trade-offs:**
  - Requiere disciplina de diseño en cada nueva `ComponentDefinition` para definir claves de slot estables y reglas de fusión.
  - La fidelidad visual está acotada a las primitivas de dibujo de Excalidraw (rectángulos, líneas, texto, marcos).

## Alternativas descartadas
- **Regeneración destructiva (borrar y recrear elementos):** Rompe `boundElements` y elimina ediciones manuales realizadas en el canvas.
- **Incrustar HTML/iframes custom (`renderEmbeddable`) para cada componente:** Rompe la estética *hand-drawn* y pierde compatibilidad al exportar a `.excalidraw`, PNG o SVG.
