/**
 * Payvo design tokens — single source of truth (docs/02-design-system.md).
 * Do NOT change values without updating the design system doc.
 * Consumed as CSS variables (dist/tokens.css) and by the Tailwind theme.
 */
export const colors = {
  violet: '#6C47FF',
  'violet-soft': '#EEF0FF',
  'violet-mid': '#C7CAFF',
  emerald: '#059669',
  coral: '#DC2626',
  amber: '#D97706',
  blue: '#2563EB',
  bg: '#F7F7F8',
  surface: '#FFFFFF',
  surface2: '#F9F9FA',
  border: '#E5E7EB',
  text: '#111827',
  'text-2': '#374151',
  'text-3': '#6B7280',
  'text-4': '#9CA3AF',
  // Tints and secondary border used by the Inter prototypes (setup/onboarding/admin-v3).
  'emerald-soft': '#ECFDF5',
  'coral-soft': '#FEF2F2',
  'amber-soft': '#FFFBEB',
  'blue-soft': '#EFF6FF',
  border2: '#D1D5DB',
} as const;

export const radius = { radius: '8px', 'radius-lg': '12px' } as const;

export const fonts = {
  sans: "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif",
  mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
} as const;
export const fontWeights = [400, 500, 600, 700] as const;

/** Compact button spec — CLAUDE.md hard rule. */
export const button = { paddingY: '.45rem', paddingX: '.875rem', fontSize: '13px', fontWeight: 500 } as const;

export const layout = { adminSidebarWidth: '240px' } as const;

export const checkout = {
  mobileMaxWidth: 640,
  mobileSheetHeight: '92vh',
  tabletCardWidth: '420px',
  desktopCardWidth: '440px',
} as const;

/** Renders the tokens as a :root CSS variable block. */
export function toCssVariables(): string {
  const lines = [
    ...Object.entries(colors).map(([k, v]) => `  --${k}:${v};`),
    ...Object.entries(radius).map(([k, v]) => `  --${k}:${v};`),
    `  --font-sans:${fonts.sans};`,
    `  --font-mono:${fonts.mono};`,
    `  --btn-py:${button.paddingY};`,
    `  --btn-px:${button.paddingX};`,
    `  --btn-fs:${button.fontSize};`,
    `  --btn-fw:${button.fontWeight};`,
  ];
  return `/* Generated from @payvo/tokens — do not edit by hand. */\n:root{\n${lines.join('\n')}\n}\n`;
}
