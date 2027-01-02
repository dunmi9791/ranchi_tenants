import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { companyMeterVendError, stronPowerCredentialError } from "../company";
import { getTariff, quoteForNaira } from "../pricing";
import { fulfillPurchase } from "../vend";

const prisma = new PrismaClient();
const hasDb = !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)("Tuya-only company purchase path", () => {
  const ids = {
    tuyaCo: "test-tuya-only-co",
    stronCo: "test-stron-only-co",
    tenant: "test-tuya-only-tenant",
    tuyaMeter: "test-tuya-only-meter",
    stronMeter: "test-stron-only-meter",
  };

  beforeAll(async () => {
    process.env.TUYA_DRY_RUN = "true";
    process.env.STRON_DRY_RUN = "true";
    await prisma.tuyaCredit.deleteMany({ where: { meterId: ids.tuyaMeter } });
    await prisma.purchase.deleteMany({ where: { userId: ids.tenant } });
    await prisma.meter.deleteMany({ where: { id: { in: [ids.tuyaMeter, ids.stronMeter] } } });
    await prisma.user.deleteMany({ where: { id: ids.tenant } });
    await prisma.company.deleteMany({ where: { id: { in: [ids.tuyaCo, ids.stronCo] } } });

    await prisma.company.create({
      data: {
        id: ids.tuyaCo,
        name: "Tuya Only Co",
        vendType: "TUYA",
        nairaPerKwh: 110,
      },
    });
    await prisma.company.create({
      data: {
        id: ids.stronCo,
        name: "Stron Only Co",
        vendType: "STRONPOWER",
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
        email: "tuya-only@ranchi.local",
        name: "Tuya Only Tenant",
        passwordHash: "x",
        companyId: ids.tuyaCo,
      },
    });
    await prisma.meter.create({
      data: {
        id: ids.tuyaMeter,
        meterNumber: "tuya-only-device-01",
        companyId: ids.tuyaCo,
        vendType: "TUYA",
        tuyaDeviceId: "tuya-only-device-01",
      },
    });
    await prisma.meter.create({
      data: {
        id: ids.stronMeter,
        meterNumber: "04168880001",
        companyId: ids.stronCo,
        vendType: "STRONPOWER",
      },
    });
  });

  afterAll(async () => {
    await prisma.tuyaCredit.deleteMany({ where: { meterId: ids.tuyaMeter } });
    await prisma.purchase.deleteMany({ where: { userId: ids.tenant } });
    await prisma.meter.deleteMany({ where: { id: { in: [ids.tuyaMeter, ids.stronMeter] } } });
    await prisma.user.deleteMany({ where: { id: ids.tenant } });
    await prisma.company.deleteMany({ where: { id: { in: [ids.tuyaCo, ids.stronCo] } } });
    await prisma.$disconnect();
  });

  it("stores a Tuya-only company with no StronPower credentials", async () => {
    const company = await prisma.company.findUniqueOrThrow({ where: { id: ids.tuyaCo } });
    expect(company.vendType).toBe("TUYA");
    expect(company.stronBaseUrl).toBeNull();
    expect(company.stronPassword).toBeNull();
    expect(stronPowerCredentialError(company)).toBeNull();
    expect(companyMeterVendError(company, "STRONPOWER")).toMatch(/Tuya-only/);
  });

  it("quotes and credits a Tuya-only company purchase in dry run without StronPower", async () => {
    const company = await prisma.company.findUniqueOrThrow({ where: { id: ids.tuyaCo } });
    const quote = quoteForNaira(1100, getTariff(company), {
      serviceFeePercent: 0,
      serviceFeeFlat: 0,
      serviceFeeCap: null,
    });
    expect(quote.kwh).toBe(10);
    expect(quote.unitPrice).toBe(110);

    const purchase = await prisma.purchase.create({
      data: {
        userId: ids.tenant,
        meterId: ids.tuyaMeter,
        companyId: ids.tuyaCo,
        kwhAmount: quote.kwh,
        nairaAmount: quote.energyAmount,
        unitPrice: quote.unitPrice,
        paystackReference: "rch_tuya_only_co",
        status: "PAID",
        paidAt: new Date(),
        vendType: "TUYA",
      },
    });

    const settled = await fulfillPurchase(purchase.id);
    expect(settled.status).toBe("VENDED");
    expect(settled.stsPin).toBeNull();
    const credit = await prisma.tuyaCredit.findUnique({ where: { idempotencyKey: "rch_tuya_only_co" } });
    expect(credit?.status).toBe("CREDITED");
    expect(credit?.chargeValue).toBe(1000);
  });

  it("keeps a StronPower company requiring credentials", async () => {
    const company = await prisma.company.findUniqueOrThrow({ where: { id: ids.stronCo } });
    expect(company.vendType).toBe("STRONPOWER");
    expect(stronPowerCredentialError(company)).toBeNull();
    expect(company.stronUsername).toBe("u");
  });
});
