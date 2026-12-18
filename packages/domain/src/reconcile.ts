import type { ExcalidrawElementLike } from './entities.js';

function shouldReplaceElement(
  existing: ExcalidrawElementLike,
  incoming: ExcalidrawElementLike,
): boolean {
  if (incoming.version > existing.version) {
    return true;
  }
  if (incoming.version < existing.version) {
    return false;
  }
  return incoming.versionNonce < existing.versionNonce;
}

/**
 * Reconciles two sets of Excalidraw elements deterministically using (version, versionNonce).
 * Higher version wins; ties are broken by lower versionNonce.
 * Order preserves existing local elements first, followed by new remote elements.
 */
export function reconcileElements<T extends ExcalidrawElementLike>(
  local: readonly T[],
  remote: readonly T[],
): T[] {
  const localIndexById = new Map<string, number>();
  const result: T[] = [];

  for (const el of local) {
    const existingIdx = localIndexById.get(el.id);
    if (existingIdx !== undefined) {
      const current = result[existingIdx]!;
      if (shouldReplaceElement(current, el)) {
        result[existingIdx] = el;
      }
      continue;
    }
    localIndexById.set(el.id, result.length);
    result.push(el);
  }

  for (const el of remote) {
    const existingIdx = localIndexById.get(el.id);
    if (existingIdx === undefined) {
      localIndexById.set(el.id, result.length);
      result.push(el);
      continue;
    }
    const current = result[existingIdx]!;
    if (shouldReplaceElement(current, el)) {
      result[existingIdx] = el;
    }
  }

  return result;
}

/**
 * Returns elements from `current` that are new or have a different (version, versionNonce)
 * than in `previous`.
 */
export function diffElements<T extends ExcalidrawElementLike>(
  previous: readonly T[],
  current: readonly T[],
): T[] {
  const prevMap = new Map<string, { version: number; versionNonce: number }>();
  for (const el of previous) {
    prevMap.set(el.id, { version: el.version, versionNonce: el.versionNonce });
  }

  const deltas: T[] = [];
  for (const el of current) {
    const prev = prevMap.get(el.id);
    if (
      !prev ||
      prev.version !== el.version ||
      prev.versionNonce !== el.versionNonce
    ) {
      deltas.push(el);
    }
  }

  return deltas;
}
