import { prisma } from '../db';
import {
  DEFAULT_ACCENT,
  DEFAULT_PUBLIC_SETTINGS,
  normalizeHex,
} from '../../src/lib/site-settings';

export type AppSettings = {
  announcement: string;
  demoStartingBalance: number;
  defaultPayoutRate: number;
  defaultMinStake: number;
  defaultMaxStake: number;
  socialTradeMarkers: boolean;
  minDeposit: number;
  siteName: string;
  supportEmail: string;
  tagline: string;
  accentColor: string;
  botAutoEnabled: boolean;
  botCopyEnabled: boolean;
  botAiTraderEnabled: boolean;
  botDefaultStake: number;
  botMaxStake: number;
  botMinFrequencySeconds: number;
  botMaxFrequencySeconds: number;
  botAiTraderWinRate: number | null;
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  announcement: '',
  demoStartingBalance: 10000,
  defaultPayoutRate: 0.82,
  defaultMinStake: 1,
  defaultMaxStake: 1000,
  socialTradeMarkers: true,
  minDeposit: DEFAULT_PUBLIC_SETTINGS.minDeposit,
  siteName: DEFAULT_PUBLIC_SETTINGS.siteName,
  supportEmail: DEFAULT_PUBLIC_SETTINGS.supportEmail,
  tagline: DEFAULT_PUBLIC_SETTINGS.tagline,
  accentColor: DEFAULT_ACCENT,
  botAutoEnabled: true,
  botCopyEnabled: true,
  botAiTraderEnabled: true,
  botDefaultStake: 10,
  botMaxStake: 1000,
  botMinFrequencySeconds: 5,
  botMaxFrequencySeconds: 3600,
  botAiTraderWinRate: null,
};

export const SETTING_KEYS: Record<keyof AppSettings, string> = {
  announcement: 'site.announcement',
  demoStartingBalance: 'demo.startingBalance',
  defaultPayoutRate: 'instrument.defaultPayoutRate',
  defaultMinStake: 'instrument.defaultMinStake',
  defaultMaxStake: 'instrument.defaultMaxStake',
  socialTradeMarkers: 'ui.socialTradeMarkers',
  minDeposit: 'payments.minDeposit',
  siteName: 'site.name',
  supportEmail: 'site.supportEmail',
  tagline: 'site.tagline',
  accentColor: 'site.accentColor',
  botAutoEnabled: 'bots.autoEnabled',
  botCopyEnabled: 'bots.copyEnabled',
  botAiTraderEnabled: 'bots.aiTraderEnabled',
  botDefaultStake: 'bots.defaultStake',
  botMaxStake: 'bots.maxStake',
  botMinFrequencySeconds: 'bots.minFrequencySeconds',
  botMaxFrequencySeconds: 'bots.maxFrequencySeconds',
  botAiTraderWinRate: 'bots.aiTraderWinRate',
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

function parseString(raw: string | undefined, fallback: string, maxLength: number) {
  if (raw === undefined) return fallback;
  return raw.trim().slice(0, maxLength);
}

function parseNullableNumber(raw: string | undefined, min: number, max: number): number | null {
  if (raw === undefined || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? clamp(value, min, max) : null;
}

function parseEmail(raw: string | undefined, fallback: string) {
  if (raw === undefined) return fallback;
  const value = raw.trim().toLowerCase().slice(0, 120);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : fallback;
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
    minDeposit: parseNumber(
      map.get(SETTING_KEYS.minDeposit),
      DEFAULT_APP_SETTINGS.minDeposit, 0.01, 1_000_000,
    ),
    siteName: parseString(map.get(SETTING_KEYS.siteName), DEFAULT_APP_SETTINGS.siteName, 60) || DEFAULT_APP_SETTINGS.siteName,
    supportEmail: parseEmail(map.get(SETTING_KEYS.supportEmail), DEFAULT_APP_SETTINGS.supportEmail),
    tagline: parseString(map.get(SETTING_KEYS.tagline), DEFAULT_APP_SETTINGS.tagline, 160),
    accentColor: normalizeHex(map.get(SETTING_KEYS.accentColor)) ?? DEFAULT_APP_SETTINGS.accentColor,
    botAutoEnabled: parseBool(map.get(SETTING_KEYS.botAutoEnabled), DEFAULT_APP_SETTINGS.botAutoEnabled),
    botCopyEnabled: parseBool(map.get(SETTING_KEYS.botCopyEnabled), DEFAULT_APP_SETTINGS.botCopyEnabled),
    botAiTraderEnabled: parseBool(map.get(SETTING_KEYS.botAiTraderEnabled), DEFAULT_APP_SETTINGS.botAiTraderEnabled),
    botDefaultStake: parseNumber(
      map.get(SETTING_KEYS.botDefaultStake),
      DEFAULT_APP_SETTINGS.botDefaultStake, 0.01, 1_000_000,
    ),
    botMaxStake: parseNumber(
      map.get(SETTING_KEYS.botMaxStake),
      DEFAULT_APP_SETTINGS.botMaxStake, 0.01, 1_000_000,
    ),
    botMinFrequencySeconds: parseNumber(
      map.get(SETTING_KEYS.botMinFrequencySeconds),
      DEFAULT_APP_SETTINGS.botMinFrequencySeconds, 1, 86_400,
    ),
    botMaxFrequencySeconds: parseNumber(
      map.get(SETTING_KEYS.botMaxFrequencySeconds),
      DEFAULT_APP_SETTINGS.botMaxFrequencySeconds, 1, 86_400,
    ),
    botAiTraderWinRate: parseNullableNumber(map.get(SETTING_KEYS.botAiTraderWinRate), 0, 100),
  };
}

export async function saveAppSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  for (const key of Object.keys(SETTING_KEYS) as (keyof AppSettings)[]) {
    const value = patch[key];
    if (value === undefined) continue;
    let normalized: string;
    if (value === null) normalized = '';
    else if (typeof value === 'boolean') normalized = value ? 'true' : 'false';
    else if (key === 'accentColor') normalized = normalizeHex(String(value)) ?? DEFAULT_ACCENT;
    else if (typeof value === 'string') normalized = value.trim();
    else normalized = String(value);
    await prisma.appSetting.upsert({
      where: { key: SETTING_KEYS[key] },
      update: { value: normalized },
      create: { key: SETTING_KEYS[key], value: normalized },
    });
  }
  return getAppSettings();
}

export async function getPublicSettings(): Promise<{
  siteName: string;
  supportEmail: string;
  tagline: string;
  accentColor: string;
  minDeposit: number;
  announcement: string;
  socialTradeMarkers: boolean;
}> {
  const s = await getAppSettings();
  return {
    siteName: s.siteName,
    supportEmail: s.supportEmail,
    tagline: s.tagline,
    accentColor: s.accentColor,
    minDeposit: s.minDeposit,
    announcement: s.announcement,
    socialTradeMarkers: s.socialTradeMarkers,
  };
}
