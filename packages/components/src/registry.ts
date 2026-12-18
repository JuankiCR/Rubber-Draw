import {
  mobileScreenComponentDefinition,
  type MobileScreenProps,
} from './definitions/mobile-screen.js';
import {
  tableComponentDefinition,
  type TableProps,
} from './definitions/table.js';
import {
  webWindowComponentDefinition,
  type WebWindowProps,
} from './definitions/web-window.js';
import type { ComponentDefinition, ComponentType } from './types.js';

export interface ComponentPropsMap {
  table: TableProps;
  mobile_screen: MobileScreenProps;
  web_window: WebWindowProps;
}

export const COMPONENT_DEFINITIONS: readonly ComponentDefinition<any>[] = [
  tableComponentDefinition,
  mobileScreenComponentDefinition,
  webWindowComponentDefinition,
];

const REGISTRY = new Map<ComponentType, ComponentDefinition<any>>(
  COMPONENT_DEFINITIONS.map((def) => [def.type, def]),
);

export function getComponentDefinition<T extends ComponentType>(
  type: T,
): ComponentDefinition<ComponentPropsMap[T]> {
  const def = REGISTRY.get(type);
  if (!def) {
    throw new Error(`Unknown parametric component type: ${type}`);
  }
  return def as ComponentDefinition<ComponentPropsMap[T]>;
}
