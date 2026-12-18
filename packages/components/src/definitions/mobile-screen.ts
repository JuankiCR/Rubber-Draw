import { z } from 'zod';
import type { ExcalidrawElementLike } from '@rubber-draw/domain';
import {
  createEllipseElement,
  createRectElement,
  createTextElement,
  readSlotText,
} from '../primitives.js';
import type { ComponentDefinition } from '../types.js';

export const mobileScreenPropsSchema = z.object({
  device: z.enum(['ios', 'android']),
  theme: z.enum(['light', 'dark']),
  state: z.enum(['default', 'loading', 'empty', 'error']),
  width: z.number().min(260).max(440),
  height: z.number().min(480).max(860),
  showStatusBar: z.boolean(),
  showBottomNav: z.boolean(),
  showKeyboard: z.boolean(),
  title: z.string(),
  subtitle: z.string(),
  ctaLabel: z.string(),
  navItems: z.array(z.string()).min(3).max(5),
});

export type MobileScreenProps = z.infer<typeof mobileScreenPropsSchema>;

export const MOBILE_SCHEMA_VERSION = 1;

const STATE_BANNER: Record<
  Exclude<MobileScreenProps['state'], 'default'>,
  { bg: string; border: string; text: string; label: string }
> = {
  loading: {
    bg: '#eef2ff',
    border: '#c7d2fe',
    text: '#3730a3',
    label: 'Cargando datos...',
  },
  empty: {
    bg: '#f8fafc',
    border: '#cbd5e1',
    text: '#475569',
    label: 'Sin elementos aún',
  },
  error: {
    bg: '#fef2f2',
    border: '#fecaca',
    text: '#b91c1c',
    label: 'Error de conexión',
  },
};

export const mobileScreenComponentDefinition: ComponentDefinition<MobileScreenProps> = {
  type: 'mobile_screen',
  label: 'Pantalla móvil',
  description: 'Mockup iOS/Android con tema claro/oscuro, estados, nav y teclado.',
  schemaVersion: MOBILE_SCHEMA_VERSION,
  schema: mobileScreenPropsSchema,
  defaultProps: () => ({
    device: 'ios',
    theme: 'light',
    state: 'default',
    width: 320,
    height: 620,
    showStatusBar: true,
    showBottomNav: true,
    showKeyboard: false,
    title: 'Mi Pantalla',
    subtitle: 'Descripción o contenido principal',
    ctaLabel: 'Continuar',
    navItems: ['Inicio', 'Buscar', 'Perfil'],
  }),
  readFromScene(props, existingBySlot) {
    return {
      ...props,
      title: readSlotText(existingBySlot, 'appbar-title', props.title),
      subtitle: readSlotText(existingBySlot, 'content-subtitle', props.subtitle),
      ctaLabel: readSlotText(existingBySlot, 'cta-label', props.ctaLabel),
      navItems: props.navItems.map((item, i) =>
        readSlotText(existingBySlot, `nav-item:${i}`, item),
      ),
    };
  },
  render(props, ctx) {
    const isDark = props.theme === 'dark';
    const bg = isDark ? '#0f172a' : '#ffffff';
    const surface = isDark ? '#1e293b' : '#f8fafc';
    const border = isDark ? '#334155' : '#0f172a';
    const subtleBorder = isDark ? '#334155' : '#e2e8f0';
    const text = isDark ? '#f8fafc' : '#0f172a';
    const muted = isDark ? '#94a3b8' : '#64748b';
    const { x: ox, y: oy } = ctx.origin;
    const { width: w, height: h } = props;
    const elements: ExcalidrawElementLike[] = [];

    // Outer device frame
    elements.push(
      createRectElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'root', {
        x: ox,
        y: oy,
        width: w,
        height: h,
        strokeColor: border,
        backgroundColor: bg,
        strokeWidth: 3,
        roundness: { type: 3, value: props.device === 'ios' ? 32 : 20 },
        isRoot: true,
        props: props as unknown as Record<string, unknown>,
      }),
    );

    let cursorY = oy + 12;

    if (props.showStatusBar) {
      elements.push(
        createTextElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'status-time', {
          x: ox + 22,
          y: cursorY,
          width: 60,
          height: 20,
          text: '9:41',
          fontSize: 12,
          strokeColor: text,
          textAlign: 'left',
          verticalAlign: 'middle',
        }),
      );

      if (props.device === 'ios') {
        elements.push(
          createRectElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'notch', {
            x: ox + w / 2 - 42,
            y: cursorY,
            width: 84,
            height: 20,
            strokeColor: '#020617',
            backgroundColor: '#020617',
            roundness: { type: 3, value: 10 },
          }),
        );
      } else {
        elements.push(
          createEllipseElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'notch', {
            x: ox + w / 2 - 7,
            y: cursorY + 3,
            width: 14,
            height: 14,
            strokeColor: '#020617',
            backgroundColor: '#020617',
          }),
        );
      }

      cursorY += 32;
    }

    // App bar
    elements.push(
      createRectElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'appbar-bg', {
        x: ox + 12,
        y: cursorY,
        width: w - 24,
        height: 46,
        strokeColor: subtleBorder,
        backgroundColor: surface,
        strokeWidth: 1,
        roundness: { type: 3, value: 10 },
      }),
    );
    elements.push(
      createTextElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'appbar-title', {
        x: ox + 24,
        y: cursorY + 11,
        width: w - 48,
        height: 24,
        text: props.title,
        fontSize: 16,
        strokeColor: text,
        textAlign: 'center',
        verticalAlign: 'middle',
      }),
    );
    cursorY += 60;

    // Optional state banner
    if (props.state !== 'default') {
      const banner = STATE_BANNER[props.state];
      elements.push(
        createRectElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'state-banner', {
          x: ox + 16,
          y: cursorY,
          width: w - 32,
          height: 40,
          strokeColor: banner.border,
          backgroundColor: banner.bg,
          strokeWidth: 1,
          roundness: { type: 3, value: 8 },
        }),
      );
      elements.push(
        createTextElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'state-text', {
          x: ox + 24,
          y: cursorY + 10,
          width: w - 48,
          height: 20,
          text: banner.label,
          fontSize: 13,
          strokeColor: banner.text,
          textAlign: 'center',
          verticalAlign: 'middle',
        }),
      );
      cursorY += 54;
    }

    // Reserve bottom area for keyboard / nav
    const kbHeight = props.showKeyboard ? 170 : 0;
    const navHeight = props.showBottomNav ? 54 : 0;
    const contentBottom = oy + h - kbHeight - navHeight - 16;
    const cardHeight = Math.max(96, Math.min(200, contentBottom - cursorY - 64));

    // Content card
    elements.push(
      createRectElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'content-card', {
        x: ox + 16,
        y: cursorY,
        width: w - 32,
        height: cardHeight,
        strokeColor: subtleBorder,
        backgroundColor: surface,
        strokeWidth: 1,
        roundness: { type: 3, value: 12 },
      }),
    );
    elements.push(
      createTextElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'content-subtitle', {
        x: ox + 28,
        y: cursorY + 18,
        width: w - 56,
        height: cardHeight - 36,
        text: props.subtitle,
        fontSize: 14,
        strokeColor: muted,
        textAlign: 'left',
        verticalAlign: 'top',
      }),
    );

    const ctaY = cursorY + cardHeight + 16;
    if (ctaY + 44 <= contentBottom + 8) {
      elements.push(
        createRectElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'cta-bg', {
          x: ox + 16,
          y: ctaY,
          width: w - 32,
          height: 44,
          strokeColor: '#4338ca',
          backgroundColor: '#4f46e5',
          strokeWidth: 1,
          roundness: { type: 3, value: 10 },
        }),
      );
      elements.push(
        createTextElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'cta-label', {
          x: ox + 24,
          y: ctaY + 12,
          width: w - 48,
          height: 20,
          text: props.ctaLabel,
          fontSize: 14,
          strokeColor: '#ffffff',
          textAlign: 'center',
          verticalAlign: 'middle',
        }),
      );
    }

    if (props.showBottomNav) {
      const navY = oy + h - kbHeight - navHeight;
      elements.push(
        createRectElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'nav-bg', {
          x: ox + 6,
          y: navY,
          width: w - 12,
          height: navHeight - 6,
          strokeColor: subtleBorder,
          backgroundColor: surface,
          strokeWidth: 1,
          roundness: { type: 3, value: 12 },
        }),
      );
      const itemW = (w - 24) / props.navItems.length;
      props.navItems.forEach((label, i) => {
        elements.push(
          createTextElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, `nav-item:${i}`, {
            x: ox + 12 + i * itemW,
            y: navY + 14,
            width: itemW,
            height: 20,
            text: label,
            fontSize: 12,
            strokeColor: i === 0 ? '#4f46e5' : muted,
            textAlign: 'center',
            verticalAlign: 'middle',
          }),
        );
      });
    }

    if (props.showKeyboard) {
      const kbY = oy + h - kbHeight;
      elements.push(
        createRectElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'kb-bg', {
          x: ox + 4,
          y: kbY,
          width: w - 8,
          height: kbHeight - 4,
          strokeColor: subtleBorder,
          backgroundColor: isDark ? '#334155' : '#e2e8f0',
          strokeWidth: 1,
          roundness: { type: 3, value: 16 },
        }),
      );
      elements.push(
        createTextElement(ctx, 'mobile_screen', MOBILE_SCHEMA_VERSION, 'kb-label', {
          x: ox + 16,
          y: kbY + kbHeight / 2 - 14,
          width: w - 32,
          height: 28,
          text: 'Q W E R T Y U I O P\nA S D F G H J K L',
          fontSize: 13,
          strokeColor: text,
          textAlign: 'center',
          verticalAlign: 'middle',
        }),
      );
    }

    return elements;
  },
};
