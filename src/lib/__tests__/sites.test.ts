import { describe, expect, it } from "vitest";
import { cidrsOverlap, isIpv4, normalizeCidr, parseCidr } from "../cidr";
import { decryptLocalKey, encryptLocalKey, omitMeterSecrets } from "../local-key";
import { effectiveDriverKind } from "../meter-driver";

describe("site LAN CIDR", () => {
  it("normalises a host address to the network CIDR", () => {
    expect(normalizeCidr("10.10.1.20/24")).toBe("10.10.1.0/24");
  });

  it("detects overlapping building subnets", () => {
    expect(cidrsOverlap("10.10.1.0/24", "10.10.1.128/25")).toBe(true);
    expect(cidrsOverlap("10.10.1.0/24", "10.10.1.0/24")).toBe(true);
    expect(cidrsOverlap("10.10.0.0/16", "10.10.1.0/24")).toBe(true);
  });

  it("allows adjacent non-overlapping subnets", () => {
    expect(cidrsOverlap("10.10.1.0/24", "10.10.2.0/24")).toBe(false);
    expect(cidrsOverlap("192.168.10.0/24", "192.168.20.0/24")).toBe(false);
  });

  it("rejects invalid CIDR and IPs", () => {
    expect(parseCidr("10.10.1.0")).toBeNull();
    expect(parseCidr("10.10.1.0/33")).toBeNull();
    expect(isIpv4("10.10.1.20")).toBe(true);
    expect(isIpv4("not-an-ip")).toBe(false);
  });
});

describe("local_key encryption", () => {
  it("round-trips and does not store the plaintext", () => {
    process.env.METER_KEY_SECRET = "test-meter-key-secret-value";
    const plain = "a1b2c3d4e5f60718";
    const stored = encryptLocalKey(plain);
    expect(stored.startsWith("v1:")).toBe(true);
    expect(stored).not.toContain(plain);
    expect(decryptLocalKey(stored)).toBe(plain);
  });

  it("strips ciphertext from API payloads", () => {
    const pub = omitMeterSecrets({ id: "m1", localKeyEncrypted: "v1:secret", meterNumber: "x" });
    expect(pub).toEqual({ id: "m1", meterNumber: "x", hasLocalKey: true });
    expect("localKeyEncrypted" in pub).toBe(false);
  });
});

describe("driver selection", () => {
  it("defaults to cloud and lets a meter override the site", () => {
    expect(effectiveDriverKind({})).toBe("CLOUD");
    expect(effectiveDriverKind({ site: { driver: "LOCAL" } })).toBe("LOCAL");
    expect(effectiveDriverKind({ driver: "CLOUD", site: { driver: "LOCAL" } })).toBe("CLOUD");
  });
});
