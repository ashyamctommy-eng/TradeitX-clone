import { prisma } from '../db.js';

export type SuspensionShape = {
  frozen: boolean;
  suspendedUntil?: Date | null;
};

/** True while a profile is frozen and any optional suspension end date has not passed. */
export function suspensionActive(profile: SuspensionShape): boolean {
  if (!profile.frozen) return false;
  if (!profile.suspendedUntil) return true;
  return profile.suspendedUntil.getTime() > Date.now();
}

/** Lazily clears a suspension whose `until` date has elapsed. Returns true if still suspended. */
export async function resolveSuspension(profile: SuspensionShape & { id: string }): Promise<boolean> {
  if (!profile.frozen) return false;
  if (profile.suspendedUntil && profile.suspendedUntil.getTime() <= Date.now()) {
    await prisma.profile.update({
      where: { id: profile.id },
      data: { frozen: false, suspendedAt: null, suspendedUntil: null, suspensionReason: null },
    }).catch(() => null);
    return false;
  }
  return true;
}

const lastTouched = new Map<string, number>();
const TOUCH_INTERVAL_MS = 60_000;

/** Best-effort throttled last-activity timestamp update. */
export function touchLastActive(userId: string) {
  const now = Date.now();
  if (now - (lastTouched.get(userId) ?? 0) < TOUCH_INTERVAL_MS) return;
  lastTouched.set(userId, now);
  prisma.profile.update({ where: { id: userId }, data: { lastActiveAt: new Date() } }).catch(() => null);
}
