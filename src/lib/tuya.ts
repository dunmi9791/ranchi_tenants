/**
 * Tuya Cloud OpenAPI client (new HMAC-SHA256 signature).
 * Secrets stay on the server. Never send clear_energy or other reset commands.
 */

import { createHash, createHmac, randomBytes } from "crypto";
import {
  effectiveDriverKind,
  type ChargeResult,
  type MeterDriver,
  type MeterSnapshot,
  type PhaseReading,
} from "./meter-driver";

export const TUYA_DEFAULT_BASE_URL = "https://openapi.tuyaeu.com";
export const EMPTY_BODY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/** Data points this app is allowed to write. Everything else is rejected. */
export const ALLOWED_WRITE_CODES = new Set(["charge_energy"]);

/** Functions that must never be sent to a meter. */
export const FORBIDDEN_WRITE_CODES = new Set([
  "clear_energy",
  "energy_reset",
  "factory_reset",
  "reset",
]);

export type TuyaCreds = {
  accessId: string;
  accessSecret: string;
  baseUrl: string;
};

export type TuyaStatusItem = { code: string; value: unknown };

type TokenCache = { accessToken: string; expireAtMs: number };

let tokenCache: TokenCache | null = null;

export function resetTuyaTokenCache() {
  tokenCache = null;
}

export function sha256Hex(body: string): string {
  return createHash("sha256").update(body, "utf8").digest("hex");
}

export function hmacSha256Hex(message: string, secret: string): string {
  return createHmac("sha256", secret).update(message, "utf8").digest("hex").toUpperCase();
}

/** Query string with keys sorted alphabetically (required or Tuya returns 1004 sign invalid). */
export function canonicalQuery(params: Record<string, string | number | undefined | null>): string {
  const entries = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => [k, String(v)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (entries.length === 0) return "";
  return entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
}

export function canonicalUrl(path: string, query?: Record<string, string | number | undefined | null>): string {
  const q = query ? canonicalQuery(query) : "";
  const normalised = path.startsWith("/") ? path : `/${path}`;
  return q ? `${normalised}?${q}` : normalised;
}

/**
 * Tuya stringToSign:
 *   METHOD + "\n" + SHA256(body) + "\n" + signedHeaders + "\n" + url
 * signedHeaders is empty unless Signature-Headers is used.
 */
export function buildStringToSign(method: string, body: string, url: string, signedHeaders = ""): string {
  return `${method.toUpperCase()}\n${sha256Hex(body)}\n${signedHeaders}\n${url}`;
}

export function signTuyaRequest(opts: {
  accessId: string;
  accessSecret: string;
  accessToken?: string;
  t: string;
  nonce: string;
  method: string;
  body: string;
  url: string;
}): string {
  const stringToSign = buildStringToSign(opts.method, opts.body, opts.url);
  const payload = opts.accessToken
    ? `${opts.accessId}${opts.accessToken}${opts.t}${opts.nonce}${stringToSign}`
    : `${opts.accessId}${opts.t}${opts.nonce}${stringToSign}`;
  return hmacSha256Hex(payload, opts.accessSecret);
}

/**
 * Decode Tuya `phase_a` raw (base64, 8 bytes):
 * 2-byte voltage × 0.1 V, 3-byte current mA, 3-byte power W.
 * Example: CPYAAX8AAFk= → 229.4 V, 0.383 A, 89 W.
 */
export function decodePhaseA(raw: string | null | undefined): PhaseReading | null {
  if (!raw || typeof raw !== "string") return null;
  let buf: Buffer;
  try {
    buf = Buffer.from(raw, "base64");
  } catch {
    return null;
  }
  if (buf.length < 8) return null;
  const voltageRaw = buf.readUInt16BE(0);
  const currentMa = buf.readUIntBE(2, 3);
  const powerW = buf.readUIntBE(5, 3);
  return {
    voltageV: voltageRaw / 10,
    currentA: currentMa / 1000,
    powerW,
  };
}

/** Scale-2 integer DP (kWh × 100) to kWh. */
export function scale2ToKwh(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.round(value) / 100;
}

export function kwhToChargeValue(kwh: number): number {
  const value = Math.round(kwh * 100);
  if (!Number.isFinite(value) || value < 1) {
    throw new Error("Charge amount must be at least 0.01 kWh");
  }
  if (value > 999999) {
    throw new Error("Charge amount exceeds the meter maximum (9999.99 kWh)");
  }
  return value;
}

export function statusMap(status: TuyaStatusItem[] | undefined | null): Map<string, unknown> {
  const map = new Map<string, unknown>();
  for (const item of status ?? []) {
    if (item?.code) map.set(item.code, item.value);
  }
  return map;
}

export function snapshotFromDevice(deviceId: string, result: Record<string, unknown>, readAt = new Date()): MeterSnapshot {
  const status = Array.isArray(result.status) ? (result.status as TuyaStatusItem[]) : [];
  const map = statusMap(status);
  const phase = decodePhaseA(typeof map.get("phase_a") === "string" ? (map.get("phase_a") as string) : null);
  const online = typeof result.online === "boolean" ? result.online : null;
  const relay = map.get("switch");
  const prepaid = map.get("switch_prepayment");
  const fault = map.get("fault");
  const leakage = map.get("leakage_current");
  const temp = map.get("temp_current");
  return {
    deviceId,
    online,
    relayOn: typeof relay === "boolean" ? relay : null,
    prepaidOn: typeof prepaid === "boolean" ? prepaid : null,
    balanceKwh: scale2ToKwh(map.get("balance_energy")),
    totalKwh: scale2ToKwh(map.get("total_forward_energy")),
    voltageV: phase?.voltageV ?? null,
    currentA: phase?.currentA ?? null,
    powerW: phase?.powerW ?? null,
    fault: typeof fault === "number" ? fault : null,
    leakageMa: typeof leakage === "number" ? leakage : null,
    tempC: typeof temp === "number" ? temp : null,
    rawStatus: result,
    readAt,
  };
}

export function tuyaCredsFromEnv(): TuyaCreds | null {
  const accessId = process.env.TUYA_ACCESS_ID?.trim();
  const accessSecret = process.env.TUYA_ACCESS_SECRET?.trim();
  const baseUrl = (process.env.TUYA_BASE_URL?.trim() || TUYA_DEFAULT_BASE_URL).replace(/\/+$/, "");
  if (!accessId || !accessSecret) return null;
  return { accessId, accessSecret, baseUrl };
}

export function isTuyaDryRun(): boolean {
  return process.env.TUYA_DRY_RUN === "true";
}

type FetchLike = typeof fetch;

export type TuyaClientOptions = {
  creds: TuyaCreds;
  fetchImpl?: FetchLike;
  now?: () => number;
  nonce?: () => string;
};

async function tuyaFetch(
  opts: TuyaClientOptions,
  method: string,
  path: string,
  query: Record<string, string | number | undefined | null> | undefined,
  bodyObj: unknown | undefined,
  accessToken?: string
): Promise<{ httpStatus: number; json: Record<string, unknown> }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const now = opts.now ?? Date.now;
  const nonce = opts.nonce ?? (() => randomBytes(16).toString("hex"));
  const body = bodyObj === undefined ? "" : JSON.stringify(bodyObj);
  const urlPath = canonicalUrl(path, query);
  const t = String(now());
  const n = nonce();
  const sign = signTuyaRequest({
    accessId: opts.creds.accessId,
    accessSecret: opts.creds.accessSecret,
    accessToken,
    t,
    nonce: n,
    method,
    body,
    url: urlPath,
  });

  const headers: Record<string, string> = {
    client_id: opts.creds.accessId,
    sign,
    t,
    sign_method: "HMAC-SHA256",
    nonce: n,
  };
  if (accessToken) headers.access_token = accessToken;
  if (body) headers["Content-Type"] = "application/json";

  const res = await fetchImpl(`${opts.creds.baseUrl}${urlPath}`, {
    method,
    headers,
    body: body || undefined,
  });
  const text = await res.text();
  let json: Record<string, unknown>;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new Error(`Tuya: non-JSON response (HTTP ${res.status}): ${text.slice(0, 200)}`);
  }
  return { httpStatus: res.status, json };
}

function tuyaError(json: Record<string, unknown>, fallback: string): string {
  const code = json.code != null ? String(json.code) : "";
  const msg = typeof json.msg === "string" ? json.msg : fallback;
  return code ? `Tuya ${code}: ${msg}` : msg;
}

export async function getTuyaAccessToken(opts: TuyaClientOptions): Promise<string> {
  const now = opts.now ?? Date.now;
  if (tokenCache && tokenCache.expireAtMs - 60_000 > now()) {
    return tokenCache.accessToken;
  }

  const { json } = await tuyaFetch(opts, "GET", "/v1.0/token", { grant_type: 1 }, undefined);
  if (json.success !== true) {
    throw new Error(tuyaError(json, "token request failed"));
  }
  const result = json.result as { access_token?: string; expire_time?: number } | undefined;
  if (!result?.access_token) throw new Error("Tuya: token response missing access_token");
  const expireSec = typeof result.expire_time === "number" ? result.expire_time : 7200;
  tokenCache = { accessToken: result.access_token, expireAtMs: now() + expireSec * 1000 };
  return result.access_token;
}

async function tuyaBusiness(
  opts: TuyaClientOptions,
  method: string,
  path: string,
  query?: Record<string, string | number | undefined | null>,
  bodyObj?: unknown
): Promise<Record<string, unknown>> {
  const token = await getTuyaAccessToken(opts);
  let { json } = await tuyaBusinessOnce(opts, method, path, query, bodyObj, token);
  // 1010 = token invalid; refresh once.
  if (json.success !== true && (json.code === 1010 || json.code === "1010")) {
    resetTuyaTokenCache();
    const fresh = await getTuyaAccessToken(opts);
    ({ json } = await tuyaBusinessOnce(opts, method, path, query, bodyObj, fresh));
  }
  return json;
}

async function tuyaBusinessOnce(
  opts: TuyaClientOptions,
  method: string,
  path: string,
  query: Record<string, string | number | undefined | null> | undefined,
  bodyObj: unknown | undefined,
  token: string
) {
  return tuyaFetch(opts, method, path, query, bodyObj, token);
}

export function assertSafeWrite(code: string) {
  if (FORBIDDEN_WRITE_CODES.has(code) || /clear|reset/i.test(code)) {
    throw new Error(`Refusing to send dangerous Tuya command: ${code}`);
  }
  if (!ALLOWED_WRITE_CODES.has(code)) {
    throw new Error(`Tuya command ${code} is not allowed`);
  }
}

export type TuyaListedDevice = {
  id: string;
  name: string;
  online: boolean | null;
  productId: string | null;
  category: string | null;
};

function asDeviceList(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) return result as Record<string, unknown>[];
  if (result && typeof result === "object") {
    const obj = result as { devices?: unknown; list?: unknown };
    if (Array.isArray(obj.devices)) return obj.devices as Record<string, unknown>[];
    if (Array.isArray(obj.list)) return obj.list as Record<string, unknown>[];
  }
  return [];
}

export function parseListedDevice(raw: Record<string, unknown>): TuyaListedDevice | null {
  const id = typeof raw.id === "string" ? raw.id : typeof raw.device_id === "string" ? raw.device_id : null;
  if (!id) return null;
  return {
    id,
    name: typeof raw.name === "string" ? raw.name : id,
    online: typeof raw.online === "boolean" ? raw.online : null,
    productId: typeof raw.product_id === "string" ? raw.product_id : typeof raw.productId === "string" ? raw.productId : null,
    category: typeof raw.category === "string" ? raw.category : null,
  };
}

/** Linked Smart Life / Tuya app user's devices. Needs TUYA_APP_UID. */
export async function listUserDevices(opts: TuyaClientOptions, uid: string): Promise<TuyaListedDevice[]> {
  const json = await tuyaBusiness(opts, "GET", `/v1.0/users/${encodeURIComponent(uid)}/devices`);
  if (json.success !== true) {
    throw new Error(tuyaError(json, `could not list devices for user ${uid}`));
  }
  return asDeviceList(json.result)
    .map(parseListedDevice)
    .filter((d): d is TuyaListedDevice => d != null);
}

export function tuyaAppUidFromEnv(): string | null {
  const uid = process.env.TUYA_APP_UID?.trim();
  return uid || null;
}

export async function readTuyaDevice(opts: TuyaClientOptions, deviceId: string): Promise<MeterSnapshot> {
  const json = await tuyaBusiness(opts, "GET", `/v1.0/devices/${encodeURIComponent(deviceId)}`);
  if (json.success !== true) {
    throw new Error(tuyaError(json, `could not read device ${deviceId}`));
  }
  const result = (json.result ?? {}) as Record<string, unknown>;
  return snapshotFromDevice(deviceId, result);
}

export async function sendChargeEnergy(
  opts: TuyaClientOptions,
  deviceId: string,
  chargeValue: number
): Promise<ChargeResult> {
  assertSafeWrite("charge_energy");
  if (!Number.isInteger(chargeValue) || chargeValue < 1 || chargeValue > 999999) {
    return { ok: false, response: null, error: `Invalid charge_energy value ${chargeValue}` };
  }
  const json = await tuyaBusiness(opts, "POST", `/v1.0/devices/${encodeURIComponent(deviceId)}/commands`, undefined, {
    commands: [{ code: "charge_energy", value: chargeValue }],
  });
  if (json.success === true && json.result === true) {
    return { ok: true, response: json };
  }
  return { ok: false, response: json, error: tuyaError(json, "charge_energy failed") };
}

/** Survives across requests and Next.js module reloads so a dry-run recharge stays visible. */
const globalForTuya = globalThis as unknown as { tuyaDryRunBalances?: Map<string, number> };
const dryRunBalances = globalForTuya.tuyaDryRunBalances ?? new Map<string, number>();
globalForTuya.tuyaDryRunBalances = dryRunBalances;

export function resetDryRunBalances() {
  dryRunBalances.clear();
}

/** Simulated driver used when TUYA_DRY_RUN=true: never POSTs commands. */
export function createDryRunMeterDriver(inner?: MeterDriver): MeterDriver {
  const balances = dryRunBalances;
  return {
    async getStatus(deviceId) {
      if (inner) {
        try {
          const snap = await inner.getStatus(deviceId);
          if (snap.balanceKwh != null) balances.set(deviceId, snap.balanceKwh);
          return snap;
        } catch {
          // Fall through to a local snapshot so local demo still works without live reads.
        }
      }
      const balance = balances.get(deviceId) ?? 10;
      return {
        deviceId,
        online: true,
        relayOn: true,
        prepaidOn: true,
        balanceKwh: balance,
        totalKwh: 100,
        voltageV: 230,
        currentA: 0.4,
        powerW: 90,
        fault: 0,
        leakageMa: 0,
        tempC: 32,
        rawStatus: { dryRun: true },
        readAt: new Date(),
      };
    },
    async chargeEnergy(deviceId, chargeValue) {
      const before = balances.get(deviceId) ?? 10;
      const after = Math.round((before + chargeValue / 100) * 100) / 100;
      balances.set(deviceId, after);
      return {
        ok: true,
        response: { dryRun: true, success: true, result: true, chargeValue, balanceAfter: after },
      };
    },
  };
}

export function createCloudMeterDriver(opts: TuyaClientOptions): MeterDriver {
  return {
    getStatus: (deviceId) => readTuyaDevice(opts, deviceId),
    chargeEnergy: (deviceId, chargeValue) => sendChargeEnergy(opts, deviceId, chargeValue),
  };
}

/** Cloud driver, wrapped in dry-run when TUYA_DRY_RUN=true. */
export function getMeterDriver(fetchImpl?: FetchLike): MeterDriver {
  const creds = tuyaCredsFromEnv();
  const cloud = creds ? createCloudMeterDriver({ creds, fetchImpl }) : undefined;
  if (isTuyaDryRun()) return createDryRunMeterDriver(cloud);
  if (!cloud) {
    throw new Error("Tuya is not configured: set TUYA_ACCESS_ID, TUYA_ACCESS_SECRET and TUYA_BASE_URL");
  }
  return cloud;
}

/**
 * Pick the driver for a meter. LOCAL is stored for a later LAN implementation;
 * until that driver exists, local meters fail closed instead of silently using cloud.
 */
export function getMeterDriverFor(
  meter: { driver?: "CLOUD" | "LOCAL" | null; site?: { driver: "CLOUD" | "LOCAL" } | null },
  fetchImpl?: FetchLike
): MeterDriver {
  if (effectiveDriverKind(meter) === "LOCAL") {
    throw new Error("Local LAN meter driver is not implemented yet. Set the meter or site driver to cloud.");
  }
  return getMeterDriver(fetchImpl);
}
