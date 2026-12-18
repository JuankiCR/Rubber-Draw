import { z } from 'zod';
import type { ExcalidrawElementLike } from '@rubber-draw/domain';
import {
  createEllipseElement,
  createRectElement,
  createTextElement,
  readSlotText,
} from '../primitives.js';
import type { ComponentDefinition } from '../types.js';

export const webWindowPropsSchema = z.object({
  chrome: z.enum(['macos', 'windows', 'minimal']),
  theme: z.enum(['light', 'dark']),
  layout: z.enum(['blank', 'sidebar', 'dashboard', 'form']),
  width: z.number().min(420).max(1200),
  height: z.number().min(300).max(820),
  title: z.string(),
  url: z.string(),
  showAddressBar: z.boolean(),
  heading: z.string(),
  bodyText: z.string(),
});

export type WebWindowProps = z.infer<typeof webWindowPropsSchema>;

export const WEB_WINDOW_SCHEMA_VERSION = 1;

export const webWindowComponentDefinition: ComponentDefinition<WebWindowProps> = {
  type: 'web_window',
  label: 'Ventana web',
  description: 'Ventana de navegador macOS/Windows con layouts dashboard, sidebar o formulario.',
  schemaVersion: WEB_WINDOW_SCHEMA_VERSION,
  schema: webWindowPropsSchema,
  defaultProps: () => ({
    chrome: 'macos',
    theme: 'light',
    layout: 'dashboard',
    width: 720,
    height: 460,
    title: 'Rubber-Draw App',
    url: 'https://app.ejemplo.com/dashboard',
    showAddressBar: true,
    heading: 'Panel Principal',
    bodyText: 'Contenido editable de la ventana web.',
  }),
  readFromScene(props, existingBySlot) {
    return {
      ...props,
      title: readSlotText(existingBySlot, 'titlebar-title', props.title),
      url: readSlotText(existingBySlot, 'addr-url', props.url),
      heading: readSlotText(existingBySlot, 'body-heading', props.heading),
      bodyText: readSlotText(existingBySlot, 'body-text', props.bodyText),
    };
  },
  render(props, ctx) {
    const isDark = props.theme === 'dark';
    const bg = isDark ? '#0f172a' : '#ffffff';
    const chromeBg = isDark ? '#1e293b' : '#f1f5f9';
    const surface = isDark ? '#1e293b' : '#f8fafc';
    const border = isDark ? '#475569' : '#cbd5e1';
    const text = isDark ? '#f8fafc' : '#0f172a';
    const muted = isDark ? '#94a3b8' : '#64748b';
    const { x: ox, y: oy } = ctx.origin;
    const { width: w, height: h } = props;
    const elements: ExcalidrawElementLike[] = [];

    // Outer window container
    elements.push(
      createRectElement(ctx, 'web_window', WEB_WINDOW_SCHEMA_VERSION, 'root', {
        x: ox,
        y: oy,
        width: w,
        height: h,
        strokeColor: border,
        backgroundColor: bg,
        strokeWidth: 2,
        roundness: { type: 3, value: 10 },
        isRoot: true,
        props: props as unknown as Record<string, unknown>,
      }),
    );

    const titleBarH = 38;
    elements.push(
      createRectElement(ctx, 'web_window', WEB_WINDOW_SCHEMA_VERSION, 'titlebar-bg', {
        x: ox,
        y: oy,
        width: w,
        height: titleBarH,
        strokeColor: border,
        backgroundColor: chromeBg,
        strokeWidth: 1,
        roundness: { type: 3, value: 8 },
      }),
    );

    // Window controls
    if (props.chrome === 'macos') {
      const colors = ['#ef4444', '#f59e0b', '#22c55e'];
      colors.forEach((c, i) => {
        elements.push(
          createEllipseElement(ctx, 'web_window', WEB_WINDOW_SCHEMA_VERSION, `ctrl-${i}`, {
            x: ox + 14 + i * 18,
            y: oy + 13,
            width: 12,
            height: 12,
            strokeColor: c,
            backgroundColor: c,
          }),
        );
      });
    } else if (props.chrome === 'windows') {
      for (let i = 0; i < 3; i++) {
        elements.push(
          createRectElement(ctx, 'web_window', WEB_WINDOW_SCHEMA_VERSION, `ctrl-${i}`, {
            x: ox + w - 74 + i * 22,
            y: oy + 13,
            width: 12,
            height: 12,
            strokeColor: muted,
            backgroundColor: 'transparent',
            strokeWidth: 1.5,
          }),
        );
      }
    }

    elements.push(
      createTextElement(ctx, 'web_window', WEB_WINDOW_SCHEMA_VERSION, 'titlebar-title', {
        x: ox + 84,
        y: oy + 9,
        width: w - 168,
        height: 20,
        text: props.title,
        fontSize: 13,
        strokeColor: text,
        textAlign: 'center',
        verticalAlign: 'middle',
      }),
    );

    let bodyY = oy + titleBarH;

    if (props.showAddressBar) {
      const addrH = 34;
      elements.push(
        createRectElement(ctx, 'web_window', WEB_WINDOW_SCHEMA_VERSION, 'addr-bg', {
          x: ox + 16,
          y: bodyY + 6,
          width: w - 32,
          height: addrH - 10,
          strokeColor: border,
          backgroundColor: bg,
          strokeWidth: 1,
          roundness: { type: 3, value: 6 },
        }),
      );
      elements.push(
        createTextElement(ctx, 'web_window', WEB_WINDOW_SCHEMA_VERSION, 'addr-url', {
          x: ox + 28,
          y: bodyY + 9,
          width: w - 56,
          height: 18,
          text: props.url,
          fontSize: 12,
          strokeColor: muted,
          textAlign: 'left',
          verticalAlign: 'middle',
        }),
      );
      bodyY += addrH + 4;
    }

    const bodyH = oy + h - bodyY;
    const hasSidebar = props.layout === 'sidebar' || props.layout === 'dashboard';
    const sidebarW = hasSidebar ? Math.min(180, Math.round(w * 0.25)) : 0;

    if (hasSidebar) {
      elements.push(
        createRectElement(ctx, 'web_window', WEB_WINDOW_SCHEMA_VERSION, 'sidebar-bg', {
          x: ox + 8,
          y: bodyY + 8,
          width: sidebarW - 12,
          height: bodyH - 16,
          strokeColor: border,
          backgroundColor: surface,
          strokeWidth: 1,
          roundness: { type: 3, value: 6 },
        }),
      );
    }

    const contentX = ox + sidebarW + 20;
    const contentW = w - sidebarW - 40;

    elements.push(
      createTextElement(ctx, 'web_window', WEB_WINDOW_SCHEMA_VERSION, 'body-heading', {
        x: contentX,
        y: bodyY + 18,
        width: contentW,
        height: 28,
        text: props.heading,
        fontSize: 19,
        strokeColor: text,
        textAlign: 'left',
        verticalAlign: 'middle',
      }),
    );

    elements.push(
      createTextElement(ctx, 'web_window', WEB_WINDOW_SCHEMA_VERSION, 'body-text', {
        x: contentX,
        y: bodyY + 52,
        width: contentW,
        height: 28,
        text: props.bodyText,
        fontSize: 13,
        strokeColor: muted,
        textAlign: 'left',
        verticalAlign: 'top',
      }),
    );

    if (props.layout === 'dashboard') {
      const cardGap = 14;
      const cardW = (contentW - cardGap * 2) / 3;
      const cardY = bodyY + 96;
      const cardH = Math.max(80, Math.min(140, bodyH - 120));
      for (let i = 0; i < 3; i++) {
        elements.push(
          createRectElement(ctx, 'web_window', WEB_WINDOW_SCHEMA_VERSION, `dash-card-${i}`, {
            x: contentX + i * (cardW + cardGap),
            y: cardY,
            width: cardW,
            height: cardH,
            strokeColor: border,
            backgroundColor: surface,
            strokeWidth: 1,
            roundness: { type: 3, value: 8 },
          }),
        );
      }
    } else if (props.layout === 'form') {
      const fieldW = Math.min(360, contentW);
      elements.push(
        createRectElement(ctx, 'web_window', WEB_WINDOW_SCHEMA_VERSION, 'form-field-0', {
          x: contentX,
          y: bodyY + 96,
          width: fieldW,
          height: 36,
          strokeColor: border,
          backgroundColor: surface,
          strokeWidth: 1,
          roundness: { type: 3, value: 6 },
        }),
      );
      elements.push(
        createRectElement(ctx, 'web_window', WEB_WINDOW_SCHEMA_VERSION, 'form-field-1', {
          x: contentX,
          y: bodyY + 144,
          width: fieldW,
          height: 36,
          strokeColor: border,
          backgroundColor: surface,
          strokeWidth: 1,
          roundness: { type: 3, value: 6 },
        }),
      );
      elements.push(
        createRectElement(ctx, 'web_window', WEB_WINDOW_SCHEMA_VERSION, 'form-btn', {
          x: contentX,
          y: bodyY + 196,
          width: 140,
          height: 38,
          strokeColor: '#4338ca',
          backgroundColor: '#4f46e5',
          strokeWidth: 1,
          roundness: { type: 3, value: 6 },
        }),
      );
    }

    return elements;
  },
};
