import { createHmac, createHash } from "crypto";
import { readFileSync } from "fs";
import { join } from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EMPTY_BODY_SHA256,
  assertSafeWrite,
  buildStringToSign,
  canonicalQuery,
  canonicalUrl,
  createCloudMeterDriver,
  decodePhaseA,
  kwhToChargeValue,
  listUserDevices,
  parseListedDevice,
  resetTuyaTokenCache,
  sha256Hex,
  signTuyaRequest,
  snapshotFromDevice,
} from "../tuya";

const creds = {
  accessId: "test-access-id",
  accessSecret: "test-access-secret",
  baseUrl: "https://openapi.tuyaeu.com",
};

afterEach(() => {
  resetTuyaTokenCache();
  vi.unstubAllGlobals();
});

describe("Tuya signing", () => {
  it("hashes an empty body to the documented SHA-256", () => {
    expect(sha256Hex("")).toBe(EMPTY_BODY_SHA256);
  });

  it("sorts query parameters alphabetically in the signed URL", () => {
    expect(canonicalQuery({ size: 100, start_time: 2, end_time: 1, codes: "balance_energy" })).toBe(
      "codes=balance_energy&end_time=1&size=100&start_time=2"
    );
    expect(canonicalUrl("/v1.0/token", { grant_type: 1 })).toBe("/v1.0/token?grant_type=1");
  });

  it("builds stringToSign as METHOD, body hash, headers, URL", () => {
    const url = "/v1.0/token?grant_type=1";
    expect(buildStringToSign("GET", "", url)).toBe(`GET\n${EMPTY_BODY_SHA256}\n\n${url}`);
  });

  it("signs token requests without an access token and business requests with one", () => {
    const t = "1700000000000";
    const nonce = "abc123";
    const url = "/v1.0/token?grant_type=1";
    const stringToSign = buildStringToSign("GET", "", url);
    const tokenSign = signTuyaRequest({
      accessId: creds.accessId,
      accessSecret: creds.accessSecret,
      t,
      nonce,
      method: "GET",
      body: "",
      url,
    });
    const expectedToken = createHmac("sha256", creds.accessSecret)
      .update(`${creds.accessId}${t}${nonce}${stringToSign}`)
      .digest("hex")
      .toUpperCase();
    expect(tokenSign).toBe(expectedToken);

    const bizUrl = "/v1.0/devices/bf1aaa54310409ca0bnyik";
    const bizSign = signTuyaRequest({
      accessId: creds.accessId,
      accessSecret: creds.accessSecret,
      accessToken: "tok_1",
      t,
      nonce,
      method: "GET",
      body: "",
      url: bizUrl,
    });
    const expectedBiz = createHmac("sha256", creds.accessSecret)
      .update(`${creds.accessId}tok_1${t}${nonce}${buildStringToSign("GET", "", bizUrl)}`)
      .digest("hex")
      .toUpperCase();
    expect(bizSign).toBe(expectedBiz);
    expect(bizSign).not.toBe(tokenSign);
  });

  it("includes the POST body hash in the signature", () => {
    const body = JSON.stringify({ commands: [{ code: "charge_energy", value: 2000 }] });
    const url = "/v1.0/devices/x/commands";
    const hash = createHash("sha256").update(body).digest("hex");
    expect(buildStringToSign("POST", body, url)).toContain(hash);
  });
});

describe("phase_a decoding", () => {
  it("decodes the live sample CPYAAX8AAFk=", () => {
    expect(decodePhaseA("CPYAAX8AAFk=")).toEqual({ voltageV: 229.4, currentA: 0.383, powerW: 89 });
  });

  it("decodes the second live sample CPUAAX0AAFg=", () => {
    expect(decodePhaseA("CPUAAX0AAFg=")).toEqual({ voltageV: 229.3, currentA: 0.381, powerW: 88 });
  });

  it("returns null for empty or short payloads", () => {
    expect(decodePhaseA("")).toBeNull();
    expect(decodePhaseA("AQI=")).toBeNull();
  });
});

describe("status snapshot and charge value", () => {
  it("scales balance and total energy by 100", () => {
    const snap = snapshotFromDevice("bf1aaa54310409ca0bnyik", {
      online: true,
      status: [
        { code: "switch", value: true },
        { code: "switch_prepayment", value: true },
        { code: "balance_energy", value: 1234 },
        { code: "total_forward_energy", value: 7356 },
        { code: "phase_a", value: "CPYAAX8AAFk=" },
        { code: "fault", value: 0 },
      ],
    });
    expect(snap.balanceKwh).toBe(12.34);
    expect(snap.totalKwh).toBe(73.56);
    expect(snap.voltageV).toBe(229.4);
    expect(snap.relayOn).toBe(true);
    expect(snap.prepaidOn).toBe(true);
    expect(snap.online).toBe(true);
  });

  it("converts kWh to charge_energy integers", () => {
    expect(kwhToChargeValue(20)).toBe(2000);
    expect(kwhToChargeValue(1.1)).toBe(110);
    expect(kwhToChargeValue(6.2)).toBe(620);
  });

  it("refuses clear_energy and other reset commands", () => {
    expect(() => assertSafeWrite("clear_energy")).toThrow(/dangerous/);
    expect(() => assertSafeWrite("energy_reset")).toThrow(/dangerous/);
    expect(() => assertSafeWrite("switch")).toThrow(/not allowed/);
    expect(() => assertSafeWrite("charge_energy")).not.toThrow();
  });
});

describe("cloud client with mock HTTP", () => {
  function mockTuya(handler: (url: string, init?: RequestInit) => { status?: number; body: unknown }) {
    const calls: { url: string; method: string; body?: string; headers: Headers }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url: String(url),
          method: init?.method ?? "GET",
          body: init?.body ? String(init.body) : undefined,
          headers: new Headers(init?.headers),
        });
        const r = handler(String(url), init);
        return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
      })
    );
    return calls;
  }

  it("caches the token and reads device status", async () => {
    const calls = mockTuya((url) => {
      if (url.includes("/v1.0/token")) {
        return { body: { success: true, result: { access_token: "tok_live", expire_time: 7200 } } };
      }
      return {
        body: {
          success: true,
          result: {
            online: true,
            status: [
              { code: "balance_energy", value: 1234 },
              { code: "total_forward_energy", value: 7356 },
              { code: "phase_a", value: "CPYAAX8AAFk=" },
              { code: "switch", value: true },
              { code: "switch_prepayment", value: true },
            ],
          },
        },
      };
    });

    const driver = createCloudMeterDriver({
      creds,
      now: () => 1_700_000_000_000,
      nonce: () => "n1",
    });
    const a = await driver.getStatus("bf1aaa54310409ca0bnyik");
    const b = await driver.getStatus("bf1aaa54310409ca0bnyik");
    expect(a.balanceKwh).toBe(12.34);
    expect(b.powerW).toBe(89);
    expect(calls.filter((c) => c.url.includes("/v1.0/token")).length).toBe(1);
    expect(calls[1].headers.get("sign_method")).toBe("HMAC-SHA256");
    expect(calls[1].headers.get("access_token")).toBe("tok_live");
    expect(calls[1].headers.get("client_id")).toBe(creds.accessId);
  });

  it("sends charge_energy and never posts clear_energy", async () => {
    const calls = mockTuya((url) => {
      if (url.includes("/v1.0/token")) {
        return { body: { success: true, result: { access_token: "tok_live", expire_time: 7200 } } };
      }
      return { body: { success: true, result: true, t: 1 } };
    });
    const driver = createCloudMeterDriver({ creds, now: () => 1, nonce: () => "n" });
    const result = await driver.chargeEnergy("bf1aaa54310409ca0bnyik", 2000);
    expect(result.ok).toBe(true);
    const command = calls.find((c) => c.url.includes("/commands"));
    expect(command?.method).toBe("POST");
    expect(command?.body).toBe(JSON.stringify({ commands: [{ code: "charge_energy", value: 2000 }] }));
    expect(calls.some((c) => c.body?.includes("clear_energy"))).toBe(false);
  });

  it("lists devices for the linked app user and parses the CSV fixture shape", async () => {
    const csv = readFileSync(join(__dirname, "../__fixtures__/tuya-user-devices.csv"), "utf8");
    const rows = csv
      .trim()
      .split("\n")
      .slice(1)
      .map((line) => {
        const [name, device_id, online, product_id] = line.split(",").map((c) => c.trim());
        return { name, id: device_id, online: online === "True", product_id };
      });
    expect(rows).toHaveLength(53);
    expect(rows.find((r) => r.id === "bf1aaa54310409ca0bnyik")?.name).toBe("GRATEFUL breaker A14.");

    mockTuya((url) => {
      if (url.includes("/v1.0/token")) {
        return { body: { success: true, result: { access_token: "tok_live", expire_time: 7200 } } };
      }
      expect(url).toContain("/v1.0/users/eu1789146379493lAkA6/devices");
      return { body: { success: true, result: rows } };
    });

    const devices = await listUserDevices({ creds, now: () => 1, nonce: () => "n" }, "eu1789146379493lAkA6");
    expect(devices).toHaveLength(53);
    expect(devices.every((d) => d.productId === "z3jngbyubvwgfrcv")).toBe(true);
    expect(parseListedDevice({ id: "x", name: "n", online: false, product_id: "z3jngbyubvwgfrcv" })?.online).toBe(false);
  });
});
