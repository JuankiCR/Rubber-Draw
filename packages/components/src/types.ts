import type { z } from 'zod';
import type { ExcalidrawElementLike } from '@rubber-draw/domain';

export type ComponentType = 'table' | 'mobile_screen' | 'web_window';

export interface RubberComponentMeta<TProps = Record<string, unknown>> {
  componentType: ComponentType;
  schemaVersion: number;
  instanceId: string;
  slotKey: string;
  isRoot?: boolean;
  props?: TProps;
}

export interface Point {
  x: number;
  y: number;
}

export interface RenderContext {
  instanceId: string;
  groupId: string;
  origin: Point;
  now: number;
}

export interface ComponentDefinition<TProps = Record<string, unknown>> {
  type: ComponentType;
  label: string;
  description: string;
  schemaVersion: number;
  schema: z.ZodType<TProps>;
  defaultProps: () => TProps;
  render: (props: TProps, ctx: RenderContext) => ExcalidrawElementLike[];
  /**
   * Reads manual canvas edits (e.g. edited cell/title text) back into props
   * before applying an Inspector patch so manual work is never overwritten.
   */
  readFromScene: (
    props: TProps,
    existingBySlot: Map<string, ExcalidrawElementLike>,
  ) => TProps;
}
