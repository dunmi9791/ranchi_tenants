import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { ChargeResult, MeterDriver, MeterSnapshot } from "../meter-driver";
import { applyTuyaCredit, balanceLooksCredited, fulfillTuyaPurchase } from "../tuya-credit";
import { fulfillPurchase } from "../vend";

const prisma = new PrismaClient();
const hasDb = !!process.env.DATABASE_URL;

function snap(deviceId: string, balanceKwh: number, extra: Partial<MeterSnapshot> = {}): MeterSnapshot {
  return {
    deviceId,
    online: true,
    relayOn: true,
    prepaidOn: true,
    balanceKwh,
    totalKwh: 70,
    voltageV: 229.4,
    currentA: 0.383,
    powerW: 89,
    fault: 0,
    leakageMa: 0,
    tempC: 32,
    rawStatus: {},
    readAt: new Date(),
    ...extra,
  };
}

function fakeDriver(opts: {
  deviceId: string;
  startBalance: number;
  failCharge?: boolean;
  offline?: boolean;
}): MeterDriver & { charges: number[] } {
  let balance = opts.startBalance;
  const charges: number[] = [];
  return {
    charges,
    async getStatus() {
      return snap(opts.deviceId, balance, { online: opts.offline ? false : true });
    },
    async chargeEnergy(_id, chargeValue): Promise<ChargeResult> {
      charges.push(chargeValue);
      if (opts.failCharge) return { ok: false, response: { success: false, msg: "offline" }, error: "meter offline" };
      balance = Math.round((balance + chargeValue / 100) * 100) / 100;
      return { ok: true, response: { success: true, result: true } };
    },
  };
}

describe("balance matching", () => {
  it("treats a rise of about the purchased kWh as already credited", () => {
    expect(balanceLooksCredited(12.34, 32.34, 20)).toBe(true);
    expect(balanceLooksCredited(12.34, 12.3, 20)).toBe(false);
  });
});

describe.skipIf(!hasDb)("Tuya credit + StronPower path (database)", () => {
  const ids = {
    company: "test-tuya-co",
    tenant: "test-tuya-tenant",
    stronMeter: "test-stron-meter",
    tuyaMeter: "test-tuya-meter",
  };

  beforeAll(async () => {
    process.env.STRON_DRY_RUN = "true";
    process.env.TUYA_DRY_RUN = "true";
    await prisma.tuyaCredit.deleteMany({ where: { meter: { companyId: ids.company } } });
    await prisma.purchase.deleteMany({ where: { companyId: ids.company } });
    await prisma.meter.deleteMany({
      where: { OR: [{ companyId: ids.company }, { meterNumber: { in: ["04169990001", "test-tuya-device-01"] } }] },
    });
    await prisma.user.deleteMany({ where: { id: ids.tenant } });
    await prisma.company.deleteMany({ where: { id: ids.company } });

    await prisma.company.create({
      data: {
        id: ids.company,
        name: "Tuya Test Co",
        stronBaseUrl: "https://stronpower.example.com",
        stronCompanyName: "Demo",
        stronUsername: "u",
        stronPassword: "p",
        nairaPerKwh: 100,
      },
    });
    await prisma.user.create({
      data: {
        id: ids.tenant,
        email: "tuya-test@ranchi.local",
        name: "Tuya Tester",
        passwordHash: "x",
        role: "TENANT",
        companyId: ids.company,
      },
    });
    await prisma.meter.create({
      data: {
        id: ids.stronMeter,
        meterNumber: "04169990001",
        companyId: ids.company,
        vendType: "STRONPOWER",
      },
    });
    await prisma.meter.create({
      data: {
        id: ids.tuyaMeter,
        meterNumber: "test-tuya-device-01",
        companyId: ids.company,
        vendType: "TUYA",
        tuyaDeviceId: "test-tuya-device-01",
      },
    });
  });

  afterAll(async () => {
    await prisma.tuyaCredit.deleteMany({ where: { meter: { companyId: ids.company } } });
    await prisma.purchase.deleteMany({ where: { companyId: ids.company } });
    await prisma.meter.deleteMany({
      where: { OR: [{ companyId: ids.company }, { meterNumber: { in: ["04169990001", "test-tuya-device-01"] } }] },
    });
    await prisma.user.deleteMany({ where: { id: ids.tenant } });
    await prisma.company.deleteMany({ where: { id: ids.company } });
    await prisma.$disconnect();
  });

  it("credits a Tuya purchase once per Paystack reference", async () => {
    const driver = fakeDriver({ deviceId: "test-tuya-device-01", startBalance: 12.34 });
    const purchase = await prisma.purchase.create({
      data: {
        userId: ids.tenant,
        meterId: ids.tuyaMeter,
        companyId: ids.company,
        kwhAmount: 20,
        nairaAmount: 2000,
        paystackReference: "rch_tuya_once",
        status: "PAID",
        paidAt: new Date(),
        vendType: "TUYA",
      },
      include: { meter: true },
    });

    const first = await fulfillTuyaPurchase(purchase, driver);
    const second = await fulfillTuyaPurchase({ ...purchase, status: first.status }, driver);
    expect(first.status).toBe("VENDED");
    expect(second.status).toBe("VENDED");
    expect(driver.charges).toEqual([2000]);

    const credit = await prisma.tuyaCredit.findUnique({ where: { idempotencyKey: "rch_tuya_once" } });
    expect(credit?.status).toBe("CREDITED");
    expect(credit?.chargeValue).toBe(2000);
    expect(credit?.balanceBefore).toBe(12.34);
    expect(credit?.balanceAfter).toBe(32.34);
    expect(credit?.commandResponse).toContain("success");
  });

  it("keeps a paid purchase failed and retryable when the meter is offline, without double credit", async () => {
    const driver = fakeDriver({ deviceId: "test-tuya-device-01", startBalance: 5, offline: true });
    const meter = await prisma.meter.findUniqueOrThrow({ where: { id: ids.tuyaMeter } });
    const purchase = await prisma.purchase.create({
      data: {
        userId: ids.tenant,
        meterId: ids.tuyaMeter,
        companyId: ids.company,
        kwhAmount: 1,
        nairaAmount: 100,
        paystackReference: "rch_tuya_offline",
        status: "PAID",
        paidAt: new Date(),
        vendType: "TUYA",
      },
    });
    const failed = await fulfillTuyaPurchase({ ...purchase, meter }, driver);
    expect(failed.status).toBe("FAILED");
    expect(failed.paidAt).not.toBeNull();
    expect(driver.charges).toEqual([]);

    const online = fakeDriver({ deviceId: "test-tuya-device-01", startBalance: 5 });
    const retry = await applyTuyaCredit({
      meter,
      kwhAmount: 1,
      idempotencyKey: "rch_tuya_offline",
      purchaseId: purchase.id,
      driver: online,
    });
    expect(retry.credit.status).toBe("CREDITED");
    expect(online.charges).toEqual([100]);

    const again = await applyTuyaCredit({
      meter,
      kwhAmount: 1,
      idempotencyKey: "rch_tuya_offline",
      purchaseId: purchase.id,
      driver: online,
    });
    expect(again.credit.status).toBe("CREDITED");
    expect(online.charges).toEqual([100]);
  });

  it("still vends a StronPower meter through the dry-run PIN path", async () => {
    const loginHtml = `<input name="__RequestVerificationToken" type="hidden" value="TOK" />`;
    const preview =
      "x^^t^^10^^x^^x^^x^^x^^x^^x^^x^^x^^x^^100^^" + Array(32).fill("0").join("^^");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const path = new URL(url).pathname;
        let body = "";
        let cookies: string[] = [];
        if (path === "/" && init?.method !== "POST") {
          body = loginHtml;
          cookies = ["__RequestVerificationToken=a"];
        } else if (path === "/") {
          cookies = [".ASPXAUTH=x"];
          body = "ok";
        } else if (path.endsWith("GetStepVending")) {
          body = JSON.stringify({
            rows: [
              {
                CUST_ID: "C1",
                METER_ID: "04169990001",
                Categories: "A",
                SStation_ID: "S",
                UNIT: "NGN",
                TotalUnit: "10",
                METER_TYPE: "Energy Meter",
              },
            ],
          });
        } else if (path.endsWith("GenStepVendingUnitInfo")) body = preview;
        else if (path.endsWith("GenStoreVendingData")) throw new Error("dry-run must skip store");
        const res = new Response(body, { status: 200 });
        Object.defineProperty(res.headers, "getSetCookie", { value: () => cookies });
        return res;
      })
    );

    const purchase = await prisma.purchase.create({
      data: {
        userId: ids.tenant,
        meterId: ids.stronMeter,
        companyId: ids.company,
        kwhAmount: 10,
        nairaAmount: 1000,
        paystackReference: "rch_stron_still",
        status: "PAID",
        paidAt: new Date(),
        vendType: "STRONPOWER",
      },
    });
    const settled = await fulfillPurchase(purchase.id);
    expect(settled.status).toBe("VENDED");
    expect(settled.stsPin).toMatch(/^99/);
    expect(settled.vendType).toBe("STRONPOWER");
    const credits = await prisma.tuyaCredit.count({ where: { purchaseId: purchase.id } });
    expect(credits).toBe(0);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });
});
