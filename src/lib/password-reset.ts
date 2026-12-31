import { createHash, randomBytes } from "crypto";
import { hashPassword } from "./auth";
import { notifyPasswordResetLink } from "./notify";
import { prisma } from "./prisma";

/** Links expire after 30 minutes, matching the production 1.12 flow. */
export const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
export const RESET_TOKEN_TTL_MINUTES = 30;
/** Don't issue another link for the same user within a minute (enumeration-safe no-op). */
export const RESET_REQUEST_COOLDOWN_MS = 60 * 1000;

/** SHA-256 hex of the raw token. Production stores only this hash. */
export function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Start a self-service reset. Always returns without revealing whether the email exists,
 * is paused, or is in the one-minute cooldown. Existing unexpired tokens stay valid.
 */
export async function requestPasswordReset(email: string, appUrl: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
    select: { id: true, name: true, email: true, phone: true, isPaused: true },
  });
  if (!user || user.isPaused) return;

  const recent = await prisma.passwordResetToken.findFirst({
    where: { userId: user.id, createdAt: { gt: new Date(Date.now() - RESET_REQUEST_COOLDOWN_MS) } },
    select: { id: true },
  });
  if (recent) return;

  const token = randomBytes(32).toString("base64url");
  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hashResetToken(token),
      expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
    },
  });

  const resetUrl = `${appUrl.replace(/\/+$/, "")}/reset-password?token=${token}`;
  const delivered = await notifyPasswordResetLink(user, resetUrl, RESET_TOKEN_TTL_MINUTES);
  if (!delivered.some((d) => !d.error)) {
    console.warn(`[Auth] password reset requested for ${user.email} but no email/SMS could be sent`);
  }
}

/**
 * Consume a reset token and set a new password. Returns an error message, or null on success.
 * Marks the token used, then deletes any other unused tokens for that user.
 */
export async function resetPasswordWithToken(token: string, password: string): Promise<string | null> {
  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashResetToken(token) },
    include: { user: { select: { id: true, isPaused: true } } },
  });
  if (!row || row.usedAt || row.expiresAt < new Date() || row.user.isPaused) {
    return "This reset link is invalid or has expired. Please request a new one.";
  }

  const passwordHash = await hashPassword(password);
  const claimed = await prisma.passwordResetToken.updateMany({
    where: { id: row.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  if (claimed.count !== 1) return "This reset link has already been used.";

  await prisma.$transaction([
    prisma.user.update({
      where: { id: row.userId },
      data: {
        passwordHash,
        mustChangePassword: false,
        sessionVersion: { increment: 1 },
      },
    }),
    prisma.passwordResetToken.deleteMany({ where: { userId: row.userId, usedAt: null } }),
  ]);
  console.log(`[Auth] password reset via link for user ${row.userId}`);
  return null;
}
