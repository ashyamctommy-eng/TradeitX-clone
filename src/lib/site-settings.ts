export type PublicSiteSettings = {
  siteName: string;
  supportEmail: string;
  tagline: string;
  accentColor: string;
  minDeposit: number;
  announcement: string;
  socialTradeMarkers: boolean;
};

export const DEFAULT_ACCENT = '#FFCC00';

export const DEFAULT_PUBLIC_SETTINGS: PublicSiteSettings = {
  siteName: 'Autopips',
  supportEmail: 'support@autopipsmarkets.com',
  tagline: 'A world of markets. A platform of possibilities.',
  accentColor: DEFAULT_ACCENT,
  minDeposit: 10,
  announcement: '',
  socialTradeMarkers: true,
};

export const ACCENT_PRESETS: { name: string; hex: string }[] = [
  { name: 'Golden', hex: '#FFCC00' },
  { name: 'Emerald', hex: '#22C55E' },
  { name: 'Ocean', hex: '#3B82F6' },
  { name: 'Violet', hex: '#8B5CF6' },
  { name: 'Sunset', hex: '#F97316' },
  { name: 'Rose', hex: '#EC4899' },
  { name: 'Teal', hex: '#14B8A6' },
  { name: 'Crimson', hex: '#EF4444' },
];

/** Normalise a 3 or 6 digit hex colour to uppercase #RRGGBB. Returns null if invalid. */
export function normalizeHex(input: string | null | undefined): string | null {
  if (!input) return null;
  let raw = input.trim();
  if (raw.startsWith('#')) raw = raw.slice(1);
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    raw = raw.split('').map((c) => c + c).join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) return null;
  return `#${raw.toUpperCase()}`;
}

function hexToRgb(hex: string) {
  const h = hex.replace('#', '');
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

function toHex(r: number, g: number, b: number) {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

function channelLum(v: number) {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance(r: number, g: number, b: number) {
  return 0.2126 * channelLum(r) + 0.7152 * channelLum(g) + 0.0722 * channelLum(b);
}

function contrast(l1: number, l2: number) {
  const a = Math.max(l1, l2);
  const b = Math.min(l1, l2);
  return (a + 0.05) / (b + 0.05);
}

function mix(rgb: { r: number; g: number; b: number }, target: { r: number; g: number; b: number }, t: number) {
  return {
    r: rgb.r + (target.r - rgb.r) * t,
    g: rgb.g + (target.g - rgb.g) * t,
    b: rgb.b + (target.b - rgb.b) * t,
  };
}

function readableOn(rgb: { r: number; g: number; b: number }, bgLum: number, target: { r: number; g: number; b: number }) {
  let t = 0;
  let cur = rgb;
  let lum = luminance(cur.r, cur.g, cur.b);
  while (contrast(lum, bgLum) < 4.5 && t < 1) {
    t = Math.min(1, t + 0.04);
    cur = mix(rgb, target, t);
    lum = luminance(cur.r, cur.g, cur.b);
  }
  return toHex(cur.r, cur.g, cur.b);
}

/** CSS variables derived from the configured accent colour. */
export function accentCssVars(input: string): Record<string, string> {
  const hex = normalizeHex(input) ?? DEFAULT_ACCENT;
  const { r, g, b } = hexToRgb(hex);
  const lum = luminance(r, g, b);
  const isLight = lum > 0.179;
  const ink = isLight ? '#0A0A0A' : '#FFFFFF';
  const hoverTarget = isLight ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
  const hover = mix({ r, g, b }, hoverTarget, isLight ? 0.1 : 0.12);
  const onLight = readableOn({ r, g, b }, 1, { r: 0, g: 0, b: 0 });
  const onDark = readableOn({ r, g, b }, luminance(10, 10, 12), { r: 255, g: 255, b: 255 });
  return {
    '--primary': hex,
    '--primary-ink': ink,
    '--primary-hover': toHex(hover.r, hover.g, hover.b),
    '--primary-on-light': onLight,
    '--primary-on-dark': onDark,
    '--primary-soft': `rgba(${r}, ${g}, ${b}, 0.14)`,
    '--primary-border': `rgba(${r}, ${g}, ${b}, 0.35)`,
    '--primary-ring': `rgba(${r}, ${g}, ${b}, 0.18)`,
    '--primary-selection': `rgba(${r}, ${g}, ${b}, 0.35)`,
    '--primary-rgb': `${r}, ${g}, ${b}`,
  };
}

export function applyAccentToDocument(input: string) {
  if (typeof document === 'undefined') return;
  const vars = accentCssVars(input);
  const root = document.documentElement;
  for (const [key, value] of Object.entries(vars)) root.style.setProperty(key, value);
}
