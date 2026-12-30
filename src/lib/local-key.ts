/**
 * Encrypt Tuya local_key at rest. The plaintext must never be logged or returned
 * to tenant-facing APIs. Admin APIs only expose whether a key is stored.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

const PREFIX = "v1";

function keyBytes(): Buffer {
  const secret = process.env.METER_KEY_SECRET || process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("Set METER_KEY_SECRET or SESSION_SECRET to encrypt meter local keys");
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

export function encryptLocalKey(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
}

export function decryptLocalKey(payload: string): string {
  const [ver, ivB64, tagB64, dataB64] = payload.split(":");
  if (ver !== PREFIX || !ivB64 || !tagB64 || !dataB64) {
    throw new Error("Unrecognised local key ciphertext");
  }
  const decipher = createDecipheriv("aes-256-gcm", keyBytes(), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
}

/** Strip secrets from a meter record before any JSON response. */
export function omitMeterSecrets<T extends { localKeyEncrypted?: string | null }>(
  meter: T
): Omit<T, "localKeyEncrypted"> & { hasLocalKey: boolean } {
  const { localKeyEncrypted, ...rest } = meter;
  return { ...rest, hasLocalKey: !!localKeyEncrypted };
}
