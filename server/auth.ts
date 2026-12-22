import type { FastifyReply, FastifyRequest } from 'fastify';
import jwt from 'jsonwebtoken';
import { prisma } from './db.js';
import { resolveSuspension, touchLastActive } from './services/accountStatus.js';

export const COOKIE = 'tx_session';
const DEV_SECRET = 'dev-jwt-secret-change-in-production';
const PLACEHOLDER_SECRETS = new Set([DEV_SECRET, 'replace-with-openssl-rand-hex-32', 'change-me-in-production']);
const SECRET = process.env.JWT_SECRET?.trim() || (process.env.NODE_ENV === 'production' ? '' : DEV_SECRET);

if (!SECRET || (process.env.NODE_ENV === 'production' && PLACEHOLDER_SECRETS.has(SECRET))) {
  throw new Error('JWT_SECRET must be set to a strong random value in production.');
}
if (process.env.NODE_ENV === 'production' && SECRET.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters in production.');
}

export function sessionCookieOptions() {
  const secure = process.env.COOKIE_SECURE !== undefined
    ? process.env.COOKIE_SECURE === 'true'
    : (process.env.PUBLIC_URL || '').startsWith('https://');
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  };
}

export function clearSessionCookieOptions() {
  const { maxAge: _maxAge, ...options } = sessionCookieOptions();
  return options;
}

export type AuthUser = {
  id: string;
  email: string;
  username: string;
  userType: string;
  frozen: boolean;
  suspensionReason: string | null;
  suspendedUntil: Date | null;
  kycRequired: boolean;
  preferredAccountType: string;
};

export function signToken(userId: string) {
  return jwt.sign({ uid: userId }, SECRET, { expiresIn: '7d' });
}

export function readToken(req: FastifyRequest): string | null {
  const c = (req.cookies as Record<string, string> | undefined)?.[COOKIE];
  if (c) return c;
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return null;
}

export function verifyToken(token: string): string | null {
  try {
    const payload = jwt.verify(token, SECRET) as { uid?: string };
    return payload.uid ?? null;
  } catch {
    return null;
  }
}

export async function loadUser(token: string | null): Promise<AuthUser | null> {
  if (!token) return null;
  const uid = verifyToken(token);
  if (!uid) return null;
  const p = await prisma.profile.findUnique({
    where: { id: uid },
    select: {
      id: true, email: true, username: true, userType: true,
      frozen: true, suspendedUntil: true, suspensionReason: true,
      kycRequired: true, preferredAccountType: true,
    },
  });
  if (!p) return null;
  const stillSuspended = await resolveSuspension(p);
  if (!stillSuspended && p.frozen) {
    return { ...p, frozen: false, suspendedUntil: null, suspensionReason: null };
  }
  if (!stillSuspended) touchLastActive(p.id);
  return p;
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

export async function requireUser(req: FastifyRequest, reply: FastifyReply) {
  const user = await loadUser(readToken(req));
  if (!user) return reply.code(401).send({ error: 'UNAUTHENTICATED' });
  if (user.frozen) {
    return reply.code(403).send({
      error: 'ACCOUNT_SUSPENDED',
      reason: user.suspensionReason,
      suspendedUntil: user.suspendedUntil?.toISOString() ?? null,
      message: user.suspensionReason
        ? `Account suspended: ${user.suspensionReason}`
        : 'Account suspended',
    });
  }
  req.user = user;
}

export async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
  const user = await loadUser(readToken(req));
  if (!user) return reply.code(401).send({ error: 'UNAUTHENTICATED' });
  if (user.userType !== 'admin') return reply.code(403).send({ error: 'ADMIN_ONLY' });
  req.user = user;
}
