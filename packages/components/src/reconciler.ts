import type { ExcalidrawElementLike } from '@rubber-draw/domain';
import { extractRubberMeta, randomNonce } from './primitives.js';
import { getComponentDefinition, type ComponentPropsMap } from './registry.js';
import type { ComponentType, Point } from './types.js';

function shortId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export interface CreatedComponentInstance<T extends ComponentType = ComponentType> {
  instanceId: string;
  groupId: string;
  elements: ExcalidrawElementLike[];
  props: ComponentPropsMap[T];
}

export function createComponentInstance<T extends ComponentType>(
  type: T,
  origin: Point,
  partialProps?: Partial<ComponentPropsMap[T]>,
): CreatedComponentInstance<T> {
  const def = getComponentDefinition(type);
  const merged = { ...def.defaultProps(), ...(partialProps ?? {}) };
  const props = def.schema.parse(merged);
  const instanceId = `cmp_${shortId()}`;
  const groupId = `grp_${shortId()}`;
  const elements = def.render(props, {
    instanceId,
    groupId,
    origin,
    now: Date.now(),
  });
  return { instanceId, groupId, elements, props };
}

export interface SelectedComponentInstance<T extends ComponentType = ComponentType> {
  instanceId: string;
  componentType: T;
  schemaVersion: number;
  origin: Point;
  props: ComponentPropsMap[T];
}

function collectInstanceElements(
  sceneElements: readonly ExcalidrawElementLike[],
  instanceId: string,
): {
  active: ExcalidrawElementLike[];
  bySlot: Map<string, ExcalidrawElementLike>;
  rootEl: ExcalidrawElementLike | null;
  groupId: string;
  origin: Point;
  componentType: ComponentType | null;
  schemaVersion: number;
  storedProps: Record<string, unknown> | null;
} {
  const active: ExcalidrawElementLike[] = [];
  const bySlot = new Map<string, ExcalidrawElementLike>();
  let rootEl: ExcalidrawElementLike | null = null;
  let componentType: ComponentType | null = null;
  let schemaVersion = 1;
  let storedProps: Record<string, unknown> | null = null;
  let groupId = `grp_${instanceId}`;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;

  for (const el of sceneElements) {
    if (el.isDeleted === true) continue;
    const meta = extractRubberMeta(el);
    if (!meta || meta.instanceId !== instanceId) continue;

    active.push(el);
    bySlot.set(meta.slotKey, el);
    componentType = meta.componentType;
    schemaVersion = meta.schemaVersion;

    const groups = el.groupIds as string[] | undefined;
    if (groups && groups[0]) {
      groupId = groups[0];
    }

    if (typeof el.x === 'number' && el.x < minX) minX = el.x;
    if (typeof el.y === 'number' && el.y < minY) minY = el.y;

    if (meta.isRoot || meta.slotKey === 'root') {
      rootEl = el;
      if (meta.props) {
        storedProps = meta.props;
      }
    }
  }

  const origin: Point =
    rootEl && typeof rootEl.x === 'number' && typeof rootEl.y === 'number'
      ? { x: rootEl.x, y: rootEl.y }
      : {
          x: Number.isFinite(minX) ? minX : 0,
          y: Number.isFinite(minY) ? minY : 0,
        };

  return {
    active,
    bySlot,
    rootEl,
    groupId,
    origin,
    componentType,
    schemaVersion,
    storedProps,
  };
}

export function findSelectedComponentInstance(
  sceneElements: readonly ExcalidrawElementLike[],
  selectedElementIds: Readonly<Record<string, boolean>>,
): SelectedComponentInstance | null {
  let targetInstanceId: string | null = null;
  for (const el of sceneElements) {
    if (el.isDeleted === true) continue;
    if (!selectedElementIds[el.id]) continue;
    const meta = extractRubberMeta(el);
    if (meta) {
      targetInstanceId = meta.instanceId;
      break;
    }
  }
  if (!targetInstanceId) return null;

  const info = collectInstanceElements(sceneElements, targetInstanceId);
  if (!info.componentType) return null;

  const def = getComponentDefinition(info.componentType);
  const baseProps = def.schema.parse({
    ...def.defaultProps(),
    ...(info.storedProps ?? {}),
  });
  const liveProps = def.readFromScene(baseProps, info.bySlot);

  return {
    instanceId: targetInstanceId,
    componentType: info.componentType,
    schemaVersion: info.schemaVersion,
    origin: info.origin,
    props: liveProps,
  };
}

export interface PatchComponentResult<T extends ComponentType = ComponentType> {
  elements: ExcalidrawElementLike[];
  changedElements: ExcalidrawElementLike[];
  props: ComponentPropsMap[T];
}

/**
 * Reconciles a parametric component update in place:
 * - Reads live origin (x, y) from canvas root so dragged components stay put.
 * - Harvests manual canvas text edits before applying explicit propsPatch.
 * - Preserves existing element IDs, `boundElements` (arrows), `frameId`, and `seed`.
 * - Increments `version` + fresh `versionNonce` on modified/deleted slots for WS collab.
 * - Marks removed slots with `isDeleted: true` tombstones instead of dropping them.
 */
export function patchComponentInScene<T extends ComponentType>(
  sceneElements: readonly ExcalidrawElementLike[],
  instanceId: string,
  propsPatch: Partial<ComponentPropsMap[T]>,
): PatchComponentResult<T> {
  const info = collectInstanceElements(sceneElements, instanceId);
  if (!info.componentType || info.active.length === 0) {
    throw new Error(`Parametric component instance '${instanceId}' not found in scene`);
  }

  const def = getComponentDefinition(info.componentType as T);
  const baseProps = def.schema.parse({
    ...def.defaultProps(),
    ...(info.storedProps ?? {}),
  });
  const harvestedProps = def.readFromScene(baseProps, info.bySlot);
  const nextProps = def.schema.parse({
    ...harvestedProps,
    ...propsPatch,
  });

  const now = Date.now();
  const desired = def.render(nextProps, {
    instanceId,
    groupId: info.groupId,
    origin: info.origin,
    now,
  });
  const desiredById = new Map<string, ExcalidrawElementLike>(
    desired.map((el) => [el.id, el]),
  );

  const seenIds = new Set<string>();
  const changedElements: ExcalidrawElementLike[] = [];
  const nextScene: ExcalidrawElementLike[] = [];

  for (const existing of sceneElements) {
    const meta = extractRubberMeta(existing);
    if (!meta || meta.instanceId !== instanceId) {
      nextScene.push(existing);
      continue;
    }

    const incoming = desiredById.get(existing.id);
    if (incoming) {
      seenIds.add(existing.id);
      const merged: ExcalidrawElementLike = {
        ...incoming,
        boundElements: existing.boundElements ?? null,
        frameId: existing.frameId ?? null,
        seed: typeof existing.seed === 'number' ? existing.seed : incoming.seed,
        version: existing.version + 1,
        versionNonce: randomNonce(),
        isDeleted: false,
        updated: now,
      };
      nextScene.push(merged);
      changedElements.push(merged);
    } else if (existing.isDeleted !== true) {
      const tombstone: ExcalidrawElementLike = {
        ...existing,
        isDeleted: true,
        version: existing.version + 1,
        versionNonce: randomNonce(),
        updated: now,
      };
      nextScene.push(tombstone);
      changedElements.push(tombstone);
    } else {
      nextScene.push(existing);
    }
  }

  for (const incoming of desired) {
    if (!seenIds.has(incoming.id)) {
      nextScene.push(incoming);
      changedElements.push(incoming);
    }
  }

  return {
    elements: nextScene,
    changedElements,
    props: nextProps,
  };
}

export function duplicateComponentInScene(
  sceneElements: readonly ExcalidrawElementLike[],
  instanceId: string,
  offset: Point = { x: 40, y: 40 },
): {
  instanceId: string;
  elements: ExcalidrawElementLike[];
  addedElements: ExcalidrawElementLike[];
} {
  const info = collectInstanceElements(sceneElements, instanceId);
  if (!info.componentType || info.active.length === 0) {
    throw new Error(`Parametric component instance '${instanceId}' not found in scene`);
  }

  const def = getComponentDefinition(info.componentType);
  const baseProps = def.schema.parse({
    ...def.defaultProps(),
    ...(info.storedProps ?? {}),
  });
  const liveProps = def.readFromScene(baseProps, info.bySlot);

  const created = createComponentInstance(
    info.componentType,
    {
      x: info.origin.x + offset.x,
      y: info.origin.y + offset.y,
    },
    liveProps,
  );

  return {
    instanceId: created.instanceId,
    elements: [...sceneElements, ...created.elements],
    addedElements: created.elements,
  };
}
