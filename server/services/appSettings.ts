import { prisma } from '../db.js';

export type AppSettings = {
  announcement: string;
  demoStartingBalance: number;
  defaultPayoutRate: number;
  defaultMinStake: number;
  defaultMaxStake: number;
  socialTradeMarkers: boolean;
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  announcement: '',
  demoStartingBalance: 10000,
  defaultPayoutRate: 0.82,
  defaultMinStake: 1,
  defaultMaxStake: 1000,
  socialTradeMarkers: true,
};

export const SETTING_KEYS: Record<keyof AppSettings, string> = {
  announcement: 'site.announcement',
  demoStartingBalance: 'demo.startingBalance',
  defaultPayoutRate: 'instrument.defaultPayoutRate',
  defaultMinStake: 'instrument.defaultMinStake',
  defaultMaxStake: 'instrument.defaultMaxStake',
  socialTradeMarkers: 'ui.socialTradeMarkers',
};

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function parseNumber(raw: string | undefined, fallback: number, min: number, max: number) {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? clamp(value, min, max) : fallback;
}

function parseBool(raw: string | undefined, fallback: boolean) {
  if (raw === undefined) return fallback;
  return raw === 'true' || raw === '1';
}

export async function getAppSettings(): Promise<AppSettings> {
  const rows = await prisma.appSetting
    .findMany({ where: { key: { in: Object.values(SETTING_KEYS) } } })
    .catch(() => [] as { key: string; value: string }[]);
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    announcement: map.get(SETTING_KEYS.announcement) ?? DEFAULT_APP_SETTINGS.announcement,
    demoStartingBalance: parseNumber(
      map.get(SETTING_KEYS.demoStartingBalance),
      DEFAULT_APP_SETTINGS.demoStartingBalance, 0, 1_000_000,
    ),
    defaultPayoutRate: parseNumber(
      map.get(SETTING_KEYS.defaultPayoutRate),
      DEFAULT_APP_SETTINGS.defaultPayoutRate, 0.1, 0.95,
    ),
    defaultMinStake: parseNumber(
      map.get(SETTING_KEYS.defaultMinStake),
      DEFAULT_APP_SETTINGS.defaultMinStake, 0.01, 1_000_000,
    ),
    defaultMaxStake: parseNumber(
      map.get(SETTING_KEYS.defaultMaxStake),
      DEFAULT_APP_SETTINGS.defaultMaxStake, 0.01, 1_000_000,
    ),
    socialTradeMarkers: parseBool(
      map.get(SETTING_KEYS.socialTradeMarkers),
      DEFAULT_APP_SETTINGS.socialTradeMarkers,
    ),
  };
}

export async function saveAppSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  for (const key of Object.keys(SETTING_KEYS) as (keyof AppSettings)[]) {
    const value = patch[key];
    if (value === undefined) continue;
    const serialized = typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value);
    await prisma.appSetting.upsert({
      where: { key: SETTING_KEYS[key] },
      update: { value: serialized },
      create: { key: SETTING_KEYS[key], value: serialized },
    });
  }
  return getAppSettings();
}

export async function getPublicSettings() {
  const s = await getAppSettings();
  return {
    announcement: s.announcement,
    socialTradeMarkers: s.socialTradeMarkers,
  };
}
