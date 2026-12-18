import { describe, expect, it } from 'vitest';
import { diffElements, reconcileElements, type ExcalidrawElementLike } from './index.js';

const el = (
  id: string,
  version: number,
  versionNonce: number,
  extra: Record<string, unknown> = {},
): ExcalidrawElementLike => ({
  id,
  version,
  versionNonce,
  ...extra,
});

describe('Element reconciliation', () => {
  it('picks higher version when reconciling elements', () => {
    const local = [el('a', 2, 50, { text: 'old' })];
    const remote = [el('a', 3, 99, { text: 'new' })];

    const merged = reconcileElements(local, remote);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.text).toBe('new');
  });

  it('breaks equal-version ties deterministically with lower versionNonce', () => {
    const a = el('a', 5, 100, { text: 'winner' });
    const b = el('a', 5, 200, { text: 'loser' });

    expect(reconcileElements([a], [b])[0]?.text).toBe('winner');
    expect(reconcileElements([b], [a])[0]?.text).toBe('winner');
  });

  it('propagates isDeleted when deletion has higher version', () => {
    const local = [el('a', 1, 10, { isDeleted: false })];
    const remote = [el('a', 2, 20, { isDeleted: true })];

    expect(reconcileElements(local, remote)[0]?.isDeleted).toBe(true);
  });

  it('preserves local order and appends new remote elements', () => {
    const local = [el('a', 1, 1), el('b', 1, 1)];
    const remote = [el('c', 1, 1), el('b', 2, 1)];

    const merged = reconcileElements(local, remote);
    expect(merged.map((m) => m.id)).toEqual(['a', 'b', 'c']);
    expect(merged[1]?.version).toBe(2);
  });

  it('computes deltas with diffElements', () => {
    const prev = [el('a', 1, 10), el('b', 2, 20)];
    const curr = [el('a', 1, 10), el('b', 2, 99), el('c', 1, 1)];

    const deltas = diffElements(prev, curr);
    expect(deltas.map((d) => d.id)).toEqual(['b', 'c']);
  });
});
