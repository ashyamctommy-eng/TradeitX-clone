import type { Metadata } from 'next';
import './globals.css';
import { getPublicSettings } from '../../server/services/appSettings';
import { accentCssVars } from '@/lib/site-settings';
import { SiteSettingsProvider } from '@/components/site-settings-context';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getPublicSettings();
  const description = settings.tagline
    ? `${settings.siteName} — ${settings.tagline}`
    : `${settings.siteName} — Multi-asset trading terminal with demo accounts, auto-trading and transparent treasury operations.`;
  return {
    title: `${settings.siteName} — Precision Trading Terminal`,
    description,
  };
}

const themeScript = `(function(){try{var t=localStorage.getItem('tx-theme');var d=t? t==='dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;if(d)document.documentElement.classList.add('dark');}catch(e){}})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const settings = await getPublicSettings();
  const accentVars = accentCssVars(settings.accentColor) as React.CSSProperties;
  return (
    <html lang="en" suppressHydrationWarning style={accentVars}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <SiteSettingsProvider initial={settings}>{children}</SiteSettingsProvider>
      </body>
    </html>
  );
}
