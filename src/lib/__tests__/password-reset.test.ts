import { createHash } from "crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, notifyPasswordResetLink } = vi.hoisted(() => ({
  prismaMock: {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    passwordResetToken: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
  notifyPasswordResetLink: vi.fn(),
}));

vi.mock("../prisma", () => ({ prisma: prismaMock }));
vi.mock("../notify", () => ({ notifyPasswordResetLink }));
vi.mock("../auth", () => ({
  hashPassword: vi.fn(async (password: string) => `hashed:${password}`),
}));

import {
  hashResetToken,
  requestPasswordReset,
  resetPasswordWithToken,
  RESET_TOKEN_TTL_MINUTES,
  RESET_TOKEN_TTL_MS,
} from "../password-reset";

const user = {
  id: "user_1",
  name: "Ada",
  email: "ada@example.com",
  phone: "08012345678",
  isPaused: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  notifyPasswordResetLink.mockResolvedValue([{ channel: "EMAIL", to: user.email, error: null }]);
  prismaMock.passwordResetToken.findFirst.mockResolvedValue(null);
  prismaMock.passwordResetToken.create.mockResolvedValue({ id: "tok_1" });
  prismaMock.$transaction.mockImplementation(async (ops: unknown) => ops);
});

describe("hashResetToken", () => {
  it("stores the SHA-256 hex of the raw token, matching production", () => {
    const token = "abc123";
    expect(hashResetToken(token)).toBe(createHash("sha256").update(token).digest("hex"));
    expect(hashResetToken(token)).toHaveLength(64);
  });
});

describe("requestPasswordReset", () => {
  it("creates a hashed 30-minute token and emails the reset link", async () => {
    prismaMock.user.findUnique.mockResolvedValue(user);
    const before = Date.now();
    await requestPasswordReset("Ada@Example.com", "https://vending.example.com/");
    const after = Date.now();

    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      select: { id: true, name: true, email: true, phone: true, isPaused: true },
    });
    expect(prismaMock.passwordResetToken.create).toHaveBeenCalledTimes(1);
    const created = prismaMock.passwordResetToken.create.mock.calls[0][0].data;
    expect(created.userId).toBe(user.id);
    expect(created.tokenHash).toHaveLength(64);
    expect(created.expiresAt.getTime()).toBeGreaterThanOrEqual(before + RESET_TOKEN_TTL_MS);
    expect(created.expiresAt.getTime()).toBeLessThanOrEqual(after + RESET_TOKEN_TTL_MS);

    expect(notifyPasswordResetLink).toHaveBeenCalledTimes(1);
    const [, resetUrl, minutes] = notifyPasswordResetLink.mock.calls[0];
    expect(minutes).toBe(RESET_TOKEN_TTL_MINUTES);
    expect(resetUrl).toMatch(/^https:\/\/vending\.example\.com\/reset-password\?token=/);
    const token = new URL(resetUrl).searchParams.get("token")!;
    expect(hashResetToken(token)).toBe(created.tokenHash);
  });

  it("does nothing for an unknown email, a paused account, or a request inside the cooldown", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    await requestPasswordReset("nobody@example.com", "https://vending.example.com");
    expect(prismaMock.passwordResetToken.create).not.toHaveBeenCalled();

    prismaMock.user.findUnique.mockResolvedValue({ ...user, isPaused: true });
    await requestPasswordReset(user.email, "https://vending.example.com");
    expect(prismaMock.passwordResetToken.create).not.toHaveBeenCalled();

    prismaMock.user.findUnique.mockResolvedValue(user);
    prismaMock.passwordResetToken.findFirst.mockResolvedValue({ id: "recent" });
    await requestPasswordReset(user.email, "https://vending.example.com");
    expect(prismaMock.passwordResetToken.create).not.toHaveBeenCalled();
    expect(notifyPasswordResetLink).not.toHaveBeenCalled();
  });
});

describe("resetPasswordWithToken", () => {
  const raw = "reset-token-value";
  const row = {
    id: "tok_1",
    userId: user.id,
    tokenHash: hashResetToken(raw),
    expiresAt: new Date(Date.now() + 60_000),
    usedAt: null,
    user: { id: user.id, isPaused: false },
  };

  it("sets the new password, bumps sessionVersion, and consumes unused tokens", async () => {
    prismaMock.passwordResetToken.findUnique.mockResolvedValue(row);
    prismaMock.passwordResetToken.updateMany.mockResolvedValue({ count: 1 });

    await expect(resetPasswordWithToken(raw, "new-password")).resolves.toBeNull();

    expect(prismaMock.passwordResetToken.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: hashResetToken(raw) },
      include: { user: { select: { id: true, isPaused: true } } },
    });
    expect(prismaMock.passwordResetToken.updateMany).toHaveBeenCalledWith({
      where: { id: row.id, usedAt: null },
      data: { usedAt: expect.any(Date) },
    });
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: user.id },
      data: {
        passwordHash: "hashed:new-password",
        mustChangePassword: false,
        sessionVersion: { increment: 1 },
      },
    });
    expect(prismaMock.passwordResetToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: user.id, usedAt: null },
    });
  });

  it("rejects missing, used, expired, or paused tokens", async () => {
    prismaMock.passwordResetToken.findUnique.mockResolvedValue(null);
    await expect(resetPasswordWithToken(raw, "new-password")).resolves.toMatch(/invalid or has expired/);

    prismaMock.passwordResetToken.findUnique.mockResolvedValue({ ...row, usedAt: new Date() });
    await expect(resetPasswordWithToken(raw, "new-password")).resolves.toMatch(/invalid or has expired/);

    prismaMock.passwordResetToken.findUnique.mockResolvedValue({
      ...row,
      expiresAt: new Date(Date.now() - 1000),
    });
    await expect(resetPasswordWithToken(raw, "new-password")).resolves.toMatch(/invalid or has expired/);

    prismaMock.passwordResetToken.findUnique.mockResolvedValue({
      ...row,
      user: { id: user.id, isPaused: true },
    });
    await expect(resetPasswordWithToken(raw, "new-password")).resolves.toMatch(/invalid or has expired/);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("rejects a token that another request already consumed", async () => {
    prismaMock.passwordResetToken.findUnique.mockResolvedValue(row);
    prismaMock.passwordResetToken.updateMany.mockResolvedValue({ count: 0 });
    await expect(resetPasswordWithToken(raw, "new-password")).resolves.toBe(
      "This reset link has already been used."
    );
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});
