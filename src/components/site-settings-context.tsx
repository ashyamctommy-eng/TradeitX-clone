'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import {
  applyAccentToDocument,
  DEFAULT_PUBLIC_SETTINGS,
  type PublicSiteSettings,
} from '@/lib/site-settings';

type Ctx = {
  settings: PublicSiteSettings;
  refresh: () => Promise<void>;
  applySettings: (patch: Partial<PublicSiteSettings>) => void;
};

const SiteSettingsCtx = createContext<Ctx | null>(null);

export function SiteSettingsProvider({
  initial, children,
}: { initial?: PublicSiteSettings; children: React.ReactNode }) {
  const [settings, setSettings] = useState<PublicSiteSettings>({
    ...DEFAULT_PUBLIC_SETTINGS,
    ...(initial ?? {}),
  });

  const applySettings = useCallback((patch: Partial<PublicSiteSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (patch.accentColor !== undefined) applyAccentToDocument(next.accentColor);
      if (patch.siteName && patch.siteName !== prev.siteName && typeof document !== 'undefined') {
        document.title = document.title.replace(prev.siteName, patch.siteName);
      }
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const next = await api<PublicSiteSettings>('/site-settings');
      applySettings(next);
    } catch {
      /* keep current settings if the API is unreachable */
    }
  }, [applySettings]);

  useEffect(() => {
    applyAccentToDocument(settings.accentColor);
    // Refresh once on mount so live DB changes are picked up without a redeploy.
    refresh();
    const onFocus = () => { refresh(); };
    const onCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<PublicSiteSettings>>).detail;
      if (detail && typeof detail === 'object') applySettings(detail);
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('site-settings:update', onCustom as EventListener);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('site-settings:update', onCustom as EventListener);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = useMemo<Ctx>(() => ({ settings, refresh, applySettings }), [settings, refresh, applySettings]);
  return <SiteSettingsCtx.Provider value={value}>{children}</SiteSettingsCtx.Provider>;
}

export function useSiteSettings() {
  const ctx = useContext(SiteSettingsCtx);
  if (!ctx) {
    return {
      settings: DEFAULT_PUBLIC_SETTINGS,
      refresh: async () => {},
      applySettings: () => {},
    } satisfies Ctx;
  }
  return ctx;
}
