import { cn } from '@/lib/cn';

export type PaymentIconKey = 'btc' | 'eth' | 'usdt' | 'ltc' | 'mpesa';

export const PAYMENT_ICONS: Record<PaymentIconKey, string> = {
  btc: '/payment-icons/btc.png',
  eth: '/payment-icons/eth.png',
  usdt: '/payment-icons/usdt.png',
  ltc: '/payment-icons/ltc.png',
  mpesa: '/payment-icons/mpesa.png',
};

export function paymentIconKey(id: string | null | undefined): PaymentIconKey | null {
  if (!id) return null;
  const k = id.toLowerCase();
  if (k === 'btc' || k === 'bitcoin') return 'btc';
  if (k === 'eth' || k === 'eth_erc20' || k === 'ethereum') return 'eth';
  if (k.startsWith('usdt') || k.startsWith('usdttrc') || k.startsWith('usdterc') || k === 'tether') return 'usdt';
  if (k === 'ltc' || k === 'litecoin') return 'ltc';
  if (k === 'mpesa' || k === 'm-pesa') return 'mpesa';
  return null;
}

const SIZES = {
  xs: 'h-6 w-6 p-0.5 rounded-md',
  sm: 'h-8 w-8 p-1 rounded-lg',
  md: 'h-10 w-10 p-1.5 rounded-xl',
  lg: 'h-12 w-12 p-1.5 rounded-xl',
} as const;

export function PaymentIcon({
  id, size = 'md', className, alt,
}: {
  id: string | null | undefined;
  size?: keyof typeof SIZES;
  className?: string;
  alt?: string;
}) {
  const key = paymentIconKey(id);
  if (!key) return null;
  return (
    <span
      className={cn(
        'inline-grid shrink-0 place-items-center overflow-hidden bg-white shadow-sm ring-1 ring-black/10',
        SIZES[size],
        className,
      )}
    >
      <img
        src={PAYMENT_ICONS[key]}
        alt={alt ?? `${key.toUpperCase()} logo`}
        className="block h-full w-full object-contain"
        loading="lazy"
        decoding="async"
      />
    </span>
  );
}
