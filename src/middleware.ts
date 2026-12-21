import { NextResponse, type NextRequest } from 'next/server';

const PROTECTED_PREFIXES = [
  '/dashboard',
  '/auto-trade',
  '/finances',
  '/transactions',
  '/payment-methods',
  '/deposit-options',
  '/mpesa-status',
  '/withdrawal',
  '/profile',
  '/support',
];

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  if (!isProtected) return NextResponse.next();

  const hasSession = Boolean(req.cookies.get('tx_session')?.value);
  if (hasSession) return NextResponse.next();

  const url = req.nextUrl.clone();
  const next = `${pathname}${search}`;
  url.pathname = '/auth';
  url.search = `?next=${encodeURIComponent(next)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    '/dashboard/:path*',
    '/auto-trade/:path*',
    '/finances/:path*',
    '/transactions/:path*',
    '/payment-methods/:path*',
    '/deposit-options/:path*',
    '/mpesa-status/:path*',
    '/withdrawal/:path*',
    '/profile/:path*',
    '/support/:path*',
  ],
};
