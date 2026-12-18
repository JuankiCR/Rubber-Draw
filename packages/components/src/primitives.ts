import type { ExcalidrawElementLike } from '@rubber-draw/domain';
import type { RenderContext, RubberComponentMeta } from './types.js';

/**
 * Deterministic positive 31-bit integer seed so rough hand-drawn strokes
 * never jitter when updating component properties from the Inspector.
 */
export function hashSeed(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const positive = h & 0x7fffffff;
  return positive === 0 ? 1 : positive;
}

export function randomNonce(): number {
  return Math.max(1, Math.floor(Math.random() * 0x7fffffff));
}

export function slotId(instanceId: string, slotKey: string): string {
  return `${instanceId}:${slotKey}`;
}

export function extractRubberMeta(el: ExcalidrawElementLike): RubberComponentMeta | null {
  const customData = el.customData;
  if (!customData || typeof customData !== 'object') return null;
  const meta = (customData as Record<string, unknown>).rubberComponent;
  if (!meta || typeof meta !== 'object') return null;
  const candidate = meta as Partial<RubberComponentMeta>;
  if (
    typeof candidate.componentType !== 'string' ||
    typeof candidate.instanceId !== 'string' ||
    typeof candidate.slotKey !== 'string' ||
    typeof candidate.schemaVersion !== 'number'
  ) {
    return null;
  }
  return candidate as RubberComponentMeta;
}

function makeBaseElement(
  ctx: RenderContext,
  componentType: RubberComponentMeta['componentType'],
  schemaVersion: number,
  slotKey: string,
  opts: {
    x: number;
    y: number;
    width: number;
    height: number;
    strokeColor: string;
    backgroundColor: string;
    strokeWidth?: number;
    strokeStyle?: 'solid' | 'dashed' | 'dotted';
    roughness?: number;
    opacity?: number;
    roundness?: { type: number; value?: number } | null;
    isRoot?: boolean;
    props?: Record<string, unknown>;
  },
): ExcalidrawElementLike {
  const id = slotId(ctx.instanceId, slotKey);
  const rubberComponent: RubberComponentMeta = {
    componentType,
    schemaVersion,
    instanceId: ctx.instanceId,
    slotKey,
    ...(opts.isRoot ? { isRoot: true, props: opts.props } : {}),
  };

  return {
    id,
    x: Math.round(opts.x * 10) / 10,
    y: Math.round(opts.y * 10) / 10,
    width: Math.max(1, Math.round(opts.width * 10) / 10),
    height: Math.max(1, Math.round(opts.height * 10) / 10),
    angle: 0,
    strokeColor: opts.strokeColor,
    backgroundColor: opts.backgroundColor,
    fillStyle: 'solid',
    strokeWidth: opts.strokeWidth ?? 1.5,
    strokeStyle: opts.strokeStyle ?? 'solid',
    roughness: opts.roughness ?? 0,
    opacity: opts.opacity ?? 100,
    groupIds: [ctx.groupId],
    frameId: null,
    index: null,
    roundness: opts.roundness ?? null,
    seed: hashSeed(id),
    version: 1,
    versionNonce: randomNonce(),
    isDeleted: false,
    boundElements: null,
    updated: ctx.now,
    link: null,
    locked: false,
    customData: { rubberComponent },
  };
}

export interface ShapeOptions {
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor: string;
  backgroundColor?: string;
  strokeWidth?: number;
  strokeStyle?: 'solid' | 'dashed' | 'dotted';
  roughness?: number;
  opacity?: number;
  roundness?: { type: number; value?: number } | null;
  isRoot?: boolean;
  props?: Record<string, unknown>;
}

export function createRectElement(
  ctx: RenderContext,
  componentType: RubberComponentMeta['componentType'],
  schemaVersion: number,
  slotKey: string,
  opts: ShapeOptions,
): ExcalidrawElementLike {
  return {
    ...makeBaseElement(ctx, componentType, schemaVersion, slotKey, {
      ...opts,
      backgroundColor: opts.backgroundColor ?? 'transparent',
    }),
    type: 'rectangle',
  };
}

export function createEllipseElement(
  ctx: RenderContext,
  componentType: RubberComponentMeta['componentType'],
  schemaVersion: number,
  slotKey: string,
  opts: ShapeOptions,
): ExcalidrawElementLike {
  return {
    ...makeBaseElement(ctx, componentType, schemaVersion, slotKey, {
      ...opts,
      backgroundColor: opts.backgroundColor ?? 'transparent',
    }),
    type: 'ellipse',
  };
}

export interface TextOptions {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fontSize?: number;
  fontFamily?: number;
  strokeColor: string;
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
}

export function createTextElement(
  ctx: RenderContext,
  componentType: RubberComponentMeta['componentType'],
  schemaVersion: number,
  slotKey: string,
  opts: TextOptions,
): ExcalidrawElementLike {
  const fontSize = opts.fontSize ?? 14;
  return {
    ...makeBaseElement(ctx, componentType, schemaVersion, slotKey, {
      x: opts.x,
      y: opts.y,
      width: opts.width,
      height: opts.height,
      strokeColor: opts.strokeColor,
      backgroundColor: 'transparent',
      strokeWidth: 1,
      roughness: 0,
    }),
    type: 'text',
    text: opts.text,
    originalText: opts.text,
    fontSize,
    fontFamily: opts.fontFamily ?? 2, // Helvetica-like clean sans
    textAlign: opts.textAlign ?? 'left',
    verticalAlign: opts.verticalAlign ?? 'middle',
    containerId: null,
    autoResize: true,
    lineHeight: 1.25,
  };
}

export function readSlotText(
  existingBySlot: Map<string, ExcalidrawElementLike>,
  slotKey: string,
  fallback: string,
): string {
  const el = existingBySlot.get(slotKey);
  if (el && el.type === 'text' && typeof el.text === 'string') {
    return el.text;
  }
  return fallback;
}
