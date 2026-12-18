import { z } from 'zod';
import type { ExcalidrawElementLike } from '@rubber-draw/domain';
import { createRectElement, createTextElement, readSlotText } from '../primitives.js';
import type { ComponentDefinition } from '../types.js';

export const tableThemeSchema = z.enum(['light', 'slate', 'indigo']);
export type TableTheme = z.infer<typeof tableThemeSchema>;

export const tablePropsSchema = z.object({
  columns: z.number().int().min(1).max(12),
  rows: z.number().int().min(1).max(20),
  hasHeader: z.boolean(),
  columnWidth: z.number().min(80).max(320),
  rowHeight: z.number().min(32).max(100),
  theme: tableThemeSchema,
  headers: z.array(z.string()),
  cells: z.array(z.array(z.string())),
});

export type TableProps = z.infer<typeof tablePropsSchema>;

const TABLE_PALETTES: Record<
  TableTheme,
  {
    border: string;
    headerBg: string;
    headerText: string;
    rowBg: string;
    rowAltBg: string;
    cellText: string;
  }
> = {
  light: {
    border: '#cbd5e1',
    headerBg: '#f1f5f9',
    headerText: '#0f172a',
    rowBg: '#ffffff',
    rowAltBg: '#f8fafc',
    cellText: '#1e293b',
  },
  slate: {
    border: '#475569',
    headerBg: '#1e293b',
    headerText: '#f8fafc',
    rowBg: '#ffffff',
    rowAltBg: '#f1f5f9',
    cellText: '#0f172a',
  },
  indigo: {
    border: '#c7d2fe',
    headerBg: '#4f46e5',
    headerText: '#ffffff',
    rowBg: '#ffffff',
    rowAltBg: '#eef2ff',
    cellText: '#1e1b4b',
  },
};

export function normalizeTableProps(props: TableProps): TableProps {
  const headers: string[] = [];
  for (let c = 0; c < props.columns; c++) {
    headers.push(props.headers[c] ?? `Columna ${c + 1}`);
  }
  const cells: string[][] = [];
  for (let r = 0; r < props.rows; r++) {
    const row: string[] = [];
    for (let c = 0; c < props.columns; c++) {
      row.push(props.cells[r]?.[c] ?? `Fila ${r + 1}`);
    }
    cells.push(row);
  }
  return { ...props, headers, cells };
}

export const TABLE_SCHEMA_VERSION = 1;

export const tableComponentDefinition: ComponentDefinition<TableProps> = {
  type: 'table',
  label: 'Tabla',
  description: 'Tabla editable con columnas, filas, encabezados y temas.',
  schemaVersion: TABLE_SCHEMA_VERSION,
  schema: tablePropsSchema,
  defaultProps: () => ({
    columns: 3,
    rows: 3,
    hasHeader: true,
    columnWidth: 150,
    rowHeight: 44,
    theme: 'indigo',
    headers: ['Columna 1', 'Columna 2', 'Columna 3'],
    cells: [
      ['Dato 1A', 'Dato 1B', 'Dato 1C'],
      ['Dato 2A', 'Dato 2B', 'Dato 2C'],
      ['Dato 3A', 'Dato 3B', 'Dato 3C'],
    ],
  }),
  readFromScene(props, existingBySlot) {
    const normalized = normalizeTableProps(props);
    const headers = normalized.headers.map((fallback, c) =>
      readSlotText(existingBySlot, `hdr-txt:${c}`, fallback),
    );
    const cells = normalized.cells.map((row, r) =>
      row.map((fallback, c) => readSlotText(existingBySlot, `cell-txt:${r}:${c}`, fallback)),
    );
    return { ...normalized, headers, cells };
  },
  render(rawProps, ctx) {
    const props = normalizeTableProps(rawProps);
    const palette = TABLE_PALETTES[props.theme];
    const totalWidth = props.columns * props.columnWidth;
    const headerHeight = props.hasHeader ? props.rowHeight : 0;
    const totalHeight = headerHeight + props.rows * props.rowHeight;
    const { x: ox, y: oy } = ctx.origin;
    const elements: ExcalidrawElementLike[] = [];

    // Outer root frame (carries canonical props)
    elements.push(
      createRectElement(ctx, 'table', TABLE_SCHEMA_VERSION, 'root', {
        x: ox,
        y: oy,
        width: totalWidth,
        height: totalHeight,
        strokeColor: palette.border,
        backgroundColor: palette.rowBg,
        strokeWidth: 2,
        roundness: { type: 3, value: 6 },
        isRoot: true,
        props: props as unknown as Record<string, unknown>,
      }),
    );

    if (props.hasHeader) {
      for (let c = 0; c < props.columns; c++) {
        const cx = ox + c * props.columnWidth;
        elements.push(
          createRectElement(ctx, 'table', TABLE_SCHEMA_VERSION, `hdr-bg:${c}`, {
            x: cx,
            y: oy,
            width: props.columnWidth,
            height: props.rowHeight,
            strokeColor: palette.border,
            backgroundColor: palette.headerBg,
            strokeWidth: 1,
          }),
        );
        elements.push(
          createTextElement(ctx, 'table', TABLE_SCHEMA_VERSION, `hdr-txt:${c}`, {
            x: cx + 12,
            y: oy + 8,
            width: props.columnWidth - 24,
            height: props.rowHeight - 16,
            text: props.headers[c]!,
            fontSize: 14,
            strokeColor: palette.headerText,
            textAlign: 'left',
            verticalAlign: 'middle',
          }),
        );
      }
    }

    for (let r = 0; r < props.rows; r++) {
      const ry = oy + headerHeight + r * props.rowHeight;
      const bg = r % 2 === 1 ? palette.rowAltBg : palette.rowBg;
      for (let c = 0; c < props.columns; c++) {
        const cx = ox + c * props.columnWidth;
        elements.push(
          createRectElement(ctx, 'table', TABLE_SCHEMA_VERSION, `cell-bg:${r}:${c}`, {
            x: cx,
            y: ry,
            width: props.columnWidth,
            height: props.rowHeight,
            strokeColor: palette.border,
            backgroundColor: bg,
            strokeWidth: 1,
          }),
        );
        elements.push(
          createTextElement(ctx, 'table', TABLE_SCHEMA_VERSION, `cell-txt:${r}:${c}`, {
            x: cx + 12,
            y: ry + 8,
            width: props.columnWidth - 24,
            height: props.rowHeight - 16,
            text: props.cells[r]![c]!,
            fontSize: 13,
            strokeColor: palette.cellText,
            textAlign: 'left',
            verticalAlign: 'middle',
          }),
        );
      }
    }

    return elements;
  },
};
