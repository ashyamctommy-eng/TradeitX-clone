import { cn } from '@/lib/cn';

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 32" className={cn('h-7 w-auto shrink-0', className)} fill="none" aria-hidden="true">
      <rect x="2" y="20" width="3" height="8" rx="1" fill="currentColor" />
      <rect x="8" y="15" width="3" height="13" rx="1" fill="currentColor" />
      <rect x="14" y="18" width="3" height="10" rx="1" fill="currentColor" />
      <rect x="20" y="12" width="3" height="16" rx="1" fill="currentColor" />
      <rect x="26" y="8" width="3" height="20" rx="1" fill="currentColor" />
      <path d="M3.5 14.5 11 9.5l8 3 10-8.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M23.5 4H29v5.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function BrandLogo({
  className, allYellow = false, colorClass = 'text-[var(--primary-on-dark)]', siteName = 'Autopips',
}: { className?: string; allYellow?: boolean; colorClass?: string; siteName?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 leading-none', className)}>
      <LogoMark className={colorClass} />
      {allYellow ? (
        <span className={cn('text-xl font-extrabold tracking-tight', colorClass)}>{siteName}</span>
      ) : (
        <span className="text-xl font-extrabold tracking-tight text-white">{siteName}</span>
      )}
    </span>
  );
}
