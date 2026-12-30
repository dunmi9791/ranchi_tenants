import type { Meter, Purchase, TuyaCredit } from "@prisma/client";
import type { MeterDriver, MeterSnapshot } from "./meter-driver";
import { prisma } from "./prisma";
import { getMeterDriverFor, kwhToChargeValue } from "./tuya";

export { LOW_BALANCE_KWH, isLowBalance } from "./meter-driver";

/** Slack when matching a balance rise to the purchased kWh (meter reports 0.01 kWh). */
const BALANCE_MATCH_KWH = 0.05;

export function balanceLooksCredited(before: number | null, after: number | null, kwh: number): boolean {
  if (before == null || after == null) return false;
  return after + 1e-9 >= before + kwh - BALANCE_MATCH_KWH;
}

export async function saveMeterSnapshot(meterId: string, snap: MeterSnapshot) {
  return prisma.meter.update({
    where: { id: meterId },
    data: {
      lastBalanceKwh: snap.balanceKwh,
      lastTotalKwh: snap.totalKwh,
      lastVoltageV: snap.voltageV,
      lastCurrentA: snap.currentA,
      lastPowerW: snap.powerW,
      lastRelayOn: snap.relayOn,
      lastOnline: snap.online,
      lastPrepaidOn: snap.prepaidOn,
      lastFault: snap.fault,
      lastLeakageMa: snap.leakageMa,
      lastTempC: snap.tempC,
      lastStatusAt: snap.readAt,
    },
  });
}

export async function refreshMeterStatus(meterId: string, driver?: MeterDriver) {
  const meter = await prisma.meter.findUnique({ where: { id: meterId }, include: { site: true } });
  if (!meter) throw new Error("Meter not found");
  if (meter.vendType !== "TUYA" || !meter.tuyaDeviceId) {
    throw new Error("Meter is not a Tuya meter");
  }
  const snap = await (driver ?? getMeterDriverFor(meter)).getStatus(meter.tuyaDeviceId);
  await saveMeterSnapshot(meter.id, snap);
  return snap;
}

function jsonSlice(value: unknown): string {
  try {
    return JSON.stringify(value).slice(0, 4000);
  } catch {
    return String(value).slice(0, 4000);
  }
}

async function markPurchaseFromCredit(purchaseId: string, credit: TuyaCredit) {
  if (credit.status === "CREDITED") {
    return prisma.purchase.update({
      where: { id: purchaseId },
      data: {
        status: "VENDED",
        vendedAt: credit.creditedAt ?? new Date(),
        errorMessage: null,
        stronResponse: credit.commandResponse,
      },
    });
  }
  if (credit.status === "PENDING") {
    // Another caller is still crediting; leave the purchase PAID.
    return prisma.purchase.findUniqueOrThrow({ where: { id: purchaseId } });
  }
  return prisma.purchase.update({
    where: { id: purchaseId },
    data: {
      status: "FAILED",
      errorMessage: (credit.errorMessage ?? "Tuya credit failed").slice(0, 1000),
      stronResponse: credit.commandResponse,
    },
  });
}

/**
 * Credit a Tuya meter for one idempotency key. Safe to call twice: a CREDITED
 * row is never charged again, and a previous attempt that already raised the
 * balance is recorded as credited without sending charge_energy a second time.
 */
export async function applyTuyaCredit(opts: {
  meter: Meter;
  kwhAmount: number;
  idempotencyKey: string;
  purchaseId?: string;
  createdById?: string;
  driver?: MeterDriver;
  /** Admin confirmed the meter balance did not already rise from a prior attempt. */
  confirmedNoCredit?: boolean;
}): Promise<{ credit: TuyaCredit; needsConfirmation?: boolean; error?: string }> {
  const meterWithSite = await prisma.meter.findUnique({
    where: { id: opts.meter.id },
    include: { site: true },
  });
  const driver = opts.driver ?? getMeterDriverFor(meterWithSite ?? opts.meter);
  if (opts.meter.vendType !== "TUYA" || !opts.meter.tuyaDeviceId) {
    throw new Error("Meter is not a Tuya meter");
  }
  const deviceId = opts.meter.tuyaDeviceId;
  const chargeValue = kwhToChargeValue(opts.kwhAmount);

  let credit = await prisma.tuyaCredit.findUnique({ where: { idempotencyKey: opts.idempotencyKey } });
  if (!credit) {
    credit = await prisma.tuyaCredit.create({
      data: {
        meterId: opts.meter.id,
        purchaseId: opts.purchaseId,
        idempotencyKey: opts.idempotencyKey,
        kwhAmount: opts.kwhAmount,
        chargeValue,
        status: "PENDING",
        createdById: opts.createdById,
      },
    });
  }

  if (credit.status === "CREDITED") {
    return { credit };
  }

  // A previous attempt may already have landed on the meter.
  if (credit.attemptedAt && credit.balanceBefore != null) {
    try {
      const nowSnap = await driver.getStatus(deviceId);
      await saveMeterSnapshot(opts.meter.id, nowSnap);
      if (balanceLooksCredited(credit.balanceBefore, nowSnap.balanceKwh, credit.kwhAmount)) {
        const credited = await prisma.tuyaCredit.update({
          where: { id: credit.id },
          data: {
            status: "CREDITED",
            balanceAfter: nowSnap.balanceKwh,
            creditedAt: new Date(),
            errorMessage: null,
          },
        });
        return { credit: credited };
      }
    } catch {
      // Status read failed; fall through to confirmation / retry rules.
    }
    if (!opts.confirmedNoCredit) {
      return {
        credit,
        needsConfirmation: true,
        error:
          "A recharge was already sent for this payment. Check the meter balance before retrying so it is not credited twice.",
      };
    }
  }

  // Claim this attempt so two callers cannot both send charge_energy.
  const claimed = await prisma.tuyaCredit.updateMany({
    where: {
      id: credit.id,
      status: { in: ["PENDING", "FAILED"] },
      updatedAt: credit.updatedAt,
    },
    data: { status: "PENDING", errorMessage: null },
  });
  if (claimed.count === 0) {
    const current = await prisma.tuyaCredit.findUniqueOrThrow({ where: { id: credit.id } });
    return { credit: current };
  }

  let before: MeterSnapshot | null = null;
  try {
    before = await driver.getStatus(deviceId);
    await saveMeterSnapshot(opts.meter.id, before);
    await prisma.tuyaCredit.update({
      where: { id: credit.id },
      data: { balanceBefore: before.balanceKwh },
    });
    if (before.online === false) {
      throw new Error("Meter is offline");
    }
    if (before.prepaidOn === false) {
      throw new Error("Meter prepaid mode is off (switch_prepayment)");
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not read meter before credit";
    const failed = await prisma.tuyaCredit.update({
      where: { id: credit.id },
      data: { status: "FAILED", errorMessage: message.slice(0, 1000) },
    });
    return { credit: failed, error: message };
  }

  await prisma.tuyaCredit.update({
    where: { id: credit.id },
    data: { attemptedAt: new Date() },
  });

  const charge = await driver.chargeEnergy(deviceId, chargeValue);
  const commandResponse = jsonSlice(charge.response ?? { error: charge.error });

  let after: MeterSnapshot | null = null;
  try {
    after = await driver.getStatus(deviceId);
    await saveMeterSnapshot(opts.meter.id, after);
  } catch {
    after = null;
  }

  if (charge.ok) {
    const credited = await prisma.tuyaCredit.update({
      where: { id: credit.id },
      data: {
        status: "CREDITED",
        commandResponse,
        balanceAfter: after?.balanceKwh ?? null,
        creditedAt: new Date(),
        errorMessage: null,
      },
    });
    return { credit: credited };
  }

  // Command reported failure, but the balance may still have risen.
  if (balanceLooksCredited(before.balanceKwh, after?.balanceKwh ?? null, opts.kwhAmount)) {
    const credited = await prisma.tuyaCredit.update({
      where: { id: credit.id },
      data: {
        status: "CREDITED",
        commandResponse,
        balanceAfter: after?.balanceKwh ?? null,
        creditedAt: new Date(),
        errorMessage: null,
      },
    });
    return { credit: credited };
  }

  const failed = await prisma.tuyaCredit.update({
    where: { id: credit.id },
    data: {
      status: "FAILED",
      commandResponse,
      balanceAfter: after?.balanceKwh ?? null,
      errorMessage: (charge.error ?? "charge_energy failed").slice(0, 1000),
    },
  });
  return { credit: failed, error: failed.errorMessage ?? undefined };
}

/** After Paystack verification: credit the Tuya meter for this purchase. */
export async function fulfillTuyaPurchase(purchase: Purchase & { meter: Meter }, driver?: MeterDriver) {
  if (purchase.status === "VENDED") {
    return prisma.purchase.findUniqueOrThrow({ where: { id: purchase.id } });
  }
  const result = await applyTuyaCredit({
    meter: purchase.meter,
    kwhAmount: purchase.kwhAmount,
    idempotencyKey: purchase.paystackReference,
    purchaseId: purchase.id,
    driver,
  });
  return markPurchaseFromCredit(purchase.id, result.credit);
}

export async function retryTuyaCredit(
  purchaseId: string,
  { confirmedNoCredit = false, driver }: { confirmedNoCredit?: boolean; driver?: MeterDriver } = {}
) {
  const purchase = await prisma.purchase.findUnique({
    where: { id: purchaseId },
    include: { meter: true, tuyaCredit: true },
  });
  if (!purchase) return { ok: false as const, error: "Purchase not found" };
  if (purchase.vendType !== "TUYA") {
    return { ok: false as const, error: "Not a Tuya purchase" };
  }
  if (purchase.status === "VENDED") {
    return { ok: true as const, purchase, error: undefined };
  }
  if (purchase.status !== "FAILED" && purchase.status !== "PAID") {
    return { ok: false as const, error: `Only paid Tuya purchases can be retried (this is ${purchase.status})` };
  }
  if (!purchase.paidAt) return { ok: false as const, error: "Purchase was never paid" };

  const result = await applyTuyaCredit({
    meter: purchase.meter,
    kwhAmount: purchase.kwhAmount,
    idempotencyKey: purchase.paystackReference,
    purchaseId: purchase.id,
    driver,
    confirmedNoCredit,
  });
  if (result.needsConfirmation) {
    return { ok: false as const, needsConfirmation: true, error: result.error };
  }
  const updated = await markPurchaseFromCredit(purchase.id, result.credit);
  return {
    ok: updated.status === "VENDED",
    purchase: updated,
    error: updated.errorMessage ?? undefined,
  };
}

export async function manualCreditMeter(opts: {
  meterId: string;
  kwhAmount: number;
  adminId: string;
  idempotencyKey: string;
  driver?: MeterDriver;
}) {
  const meter = await prisma.meter.findUnique({ where: { id: opts.meterId } });
  if (!meter) return { ok: false as const, error: "Meter not found" };
  if (meter.vendType !== "TUYA") return { ok: false as const, error: "Manual credit is only for Tuya meters" };
  const result = await applyTuyaCredit({
    meter,
    kwhAmount: opts.kwhAmount,
    idempotencyKey: opts.idempotencyKey,
    createdById: opts.adminId,
    driver: opts.driver,
    confirmedNoCredit: true,
  });
  return {
    ok: result.credit.status === "CREDITED",
    credit: result.credit,
    error: result.error,
  };
}
