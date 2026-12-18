import { describe, expect, it } from 'vitest';
import type { ExcalidrawElementLike } from '@rubber-draw/domain';
import {
  createComponentInstance,
  duplicateComponentInScene,
  extractRubberMeta,
  findSelectedComponentInstance,
  patchComponentInScene,
  slotId,
} from './index.js';

describe('@rubber-draw/components engine', () => {
  it('creates table, mobile_screen, and web_window with stable slot IDs and shared groupId', () => {
    for (const type of ['table', 'mobile_screen', 'web_window'] as const) {
      const created = createComponentInstance(type, { x: 100, y: 200 });
      expect(created.elements.length).toBeGreaterThan(3);

      const root = created.elements.find((el) => el.id === slotId(created.instanceId, 'root'));
      expect(root).toBeDefined();
      expect(root?.x).toBe(100);
      expect(root?.y).toBe(200);

      for (const el of created.elements) {
        const meta = extractRubberMeta(el);
        expect(meta?.componentType).toBe(type);
        expect(meta?.instanceId).toBe(created.instanceId);
        expect(el.id).toBe(slotId(created.instanceId, meta!.slotKey));
        expect(el.groupIds).toEqual([created.groupId]);
        expect(typeof el.seed).toBe('number');
      }
    }
  });

  it('preserves boundElements (arrows), frameId, seed, and bumps version on patch', () => {
    const created = createComponentInstance('table', { x: 50, y: 50 });
    const targetCellId = slotId(created.instanceId, 'cell-bg:0:0');

    const withBinding: ExcalidrawElementLike[] = created.elements.map((el) =>
      el.id === targetCellId
        ? {
            ...el,
            boundElements: [{ id: 'arrow-1', type: 'arrow' }],
            frameId: 'frame-1',
          }
        : el,
    );
    const originalSeed = withBinding.find((e) => e.id === targetCellId)?.seed;

    const patched = patchComponentInScene<'table'>(withBinding, created.instanceId, {
      rows: 4,
      theme: 'slate',
    });

    const updatedCell = patched.elements.find((e) => e.id === targetCellId);
    expect(updatedCell).toBeDefined();
    expect(updatedCell?.boundElements).toEqual([{ id: 'arrow-1', type: 'arrow' }]);
    expect(updatedCell?.frameId).toBe('frame-1');
    expect(updatedCell?.seed).toBe(originalSeed);
    expect(updatedCell?.version).toBe(2);
    expect(updatedCell?.isDeleted).toBe(false);
  });

  it('preserves dragged live origin (x, y) on Inspector patch', () => {
    const created = createComponentInstance('mobile_screen', { x: 10, y: 20 });
    const dx = 250;
    const dy = 140;
    const dragged = created.elements.map((el) => ({
      ...el,
      x: (el.x as number) + dx,
      y: (el.y as number) + dy,
    }));

    const patched = patchComponentInScene<'mobile_screen'>(dragged, created.instanceId, {
      theme: 'dark',
    });
    const root = patched.elements.find((e) => e.id === slotId(created.instanceId, 'root'));
    expect(root?.x).toBe(10 + dx);
    expect(root?.y).toBe(20 + dy);
  });

  it('harvests manual canvas text edits before patching (anti-split-brain)', () => {
    const table = createComponentInstance('table', { x: 0, y: 0 });
    const cellTextId = slotId(table.instanceId, 'cell-txt:0:1');
    const editedTable = table.elements.map((el) =>
      el.id === cellTextId
        ? { ...el, text: 'Editado a mano', originalText: 'Editado a mano', version: 3 }
        : el,
    );

    const patchedTable = patchComponentInScene<'table'>(editedTable, table.instanceId, {
      rows: 4,
      theme: 'light',
    });
    expect(patchedTable.elements.find((e) => e.id === cellTextId)?.text).toBe('Editado a mano');
    expect(patchedTable.props.cells[0]?.[1]).toBe('Editado a mano');

    const mobile = createComponentInstance('mobile_screen', { x: 0, y: 0 });
    const titleId = slotId(mobile.instanceId, 'appbar-title');
    const editedMobile = mobile.elements.map((el) =>
      el.id === titleId ? { ...el, text: 'Checkout v2', originalText: 'Checkout v2' } : el,
    );
    const patchedMobile = patchComponentInScene<'mobile_screen'>(editedMobile, mobile.instanceId, {
      theme: 'dark',
      showKeyboard: true,
    });
    expect(patchedMobile.elements.find((e) => e.id === titleId)?.text).toBe('Checkout v2');
    expect(patchedMobile.props.title).toBe('Checkout v2');
  });

  it('emits isDeleted tombstones when shrinking a table so collab syncs removals', () => {
    const created = createComponentInstance('table', { x: 0, y: 0 }, { rows: 4, columns: 3 });
    const removedCellId = slotId(created.instanceId, 'cell-txt:3:2');

    const patched = patchComponentInScene<'table'>(created.elements, created.instanceId, {
      rows: 2,
    });

    const tombstone = patched.elements.find((e) => e.id === removedCellId);
    expect(tombstone).toBeDefined();
    expect(tombstone?.isDeleted).toBe(true);
    expect(tombstone?.version).toBe(2);
    expect(patched.changedElements.some((e) => e.id === removedCellId && e.isDeleted === true)).toBe(true);
  });

  it('finds selected instance and duplicates with manual edits and offset origin', () => {
    const created = createComponentInstance('web_window', { x: 100, y: 100 });
    const headingId = slotId(created.instanceId, 'body-heading');
    const edited = created.elements.map((el) =>
      el.id === headingId ? { ...el, text: 'Dashboard Pro', originalText: 'Dashboard Pro' } : el,
    );

    const selected = findSelectedComponentInstance(edited, { [headingId]: true });
    expect(selected?.instanceId).toBe(created.instanceId);
    expect(selected?.componentType).toBe('web_window');
    expect((selected?.props as { heading: string }).heading).toBe('Dashboard Pro');

    const dup = duplicateComponentInScene(edited, created.instanceId, { x: 50, y: 60 });
    expect(dup.instanceId).not.toBe(created.instanceId);
    const dupRoot = dup.addedElements.find((e) => e.id === slotId(dup.instanceId, 'root'));
    const dupHeading = dup.addedElements.find((e) => e.id === slotId(dup.instanceId, 'body-heading'));
    expect(dupRoot?.x).toBe(150);
    expect(dupRoot?.y).toBe(160);
    expect(dupHeading?.text).toBe('Dashboard Pro');
  });
});
