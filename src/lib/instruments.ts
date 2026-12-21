export const CATEGORY_ORDER = ['OTC', 'Forex', 'Crypto', 'Commodities', 'Stocks', 'Indices'];

const CURRENCY_FLAGS: Record<string, string> = {
  EUR: '🇪🇺', USD: '🇺🇸', GBP: '🇬🇧', JPY: '🇯🇵', AUD: '🇦🇺', CAD: '🇨🇦',
  NZD: '🇳🇿', CHF: '🇨🇭', KES: '🇰🇪', ZAR: '🇿🇦', CNY: '🇨🇳', NGN: '🇳🇬',
};

const ASSET_ICONS: Record<string, string> = {
  BTC: '₿', ETH: 'Ξ', SOL: '◎', XRP: '✕', LTC: 'Ł', BNB: '◈', DOGE: 'Ð',
  XAU: '🥇', XAG: '🥈', WTI: '🛢️',
  AAPL: '🍎', TSLA: '⚡', NVDA: '🟩',
  SPX500: '🇺🇸', US100: '📈', GER40: '🇩🇪',
};

export function displaySymbol(symbol: string) {
  return symbol.replace(/\s+OTC$/i, '').trim();
}

export function isOtc(symbol: string, mode?: string) {
  return /\s+OTC$/i.test(symbol) || mode === 'OTC';
}

export function symbolIcon(symbol: string) {
  const clean = displaySymbol(symbol);
  const [base, quote] = clean.split('/');
  if (ASSET_ICONS[base]) return ASSET_ICONS[base];
  const b = CURRENCY_FLAGS[base] ?? '📈';
  const q = quote ? (CURRENCY_FLAGS[quote] ?? '') : '';
  return `${b}${q}`;
}

export function categoryRank(category: string) {
  const i = CATEGORY_ORDER.indexOf(category);
  return i === -1 ? CATEGORY_ORDER.length : i;
}

export function formatPrice(price: number, digits = 5) {
  if (!Number.isFinite(price) || price <= 0) return '—';
  return price.toFixed(digits);
}
