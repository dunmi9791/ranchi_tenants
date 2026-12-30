import { prisma } from "./prisma";
import { listUserDevices, tuyaAppUidFromEnv, tuyaCredsFromEnv, type TuyaListedDevice } from "./tuya";

export const TUYA_METER_PRODUCT_ID = "z3jngbyubvwgfrcv";

export type SyncMetersResult = {
  created: number;
  updated: number;
  skipped: number;
  devices: { id: string; name: string; online: boolean | null; action: "created" | "updated" | "skipped"; reason?: string }[];
};

/**
 * Import Tuya Device IDs as unmapped meters. Does not place meters in units or
 * assign tenants — names from Tuya are inconsistent, so an admin maps them.
 */
export async function syncTuyaMeters(opts: {
  companyId: string;
  devices?: TuyaListedDevice[];
}): Promise<SyncMetersResult> {
  const company = await prisma.company.findUnique({ where: { id: opts.companyId } });
  if (!company) throw new Error("Company not found");

  let devices = opts.devices;
  if (!devices) {
    const creds = tuyaCredsFromEnv();
    const uid = tuyaAppUidFromEnv();
    if (!creds) throw new Error("Tuya is not configured: set TUYA_ACCESS_ID, TUYA_ACCESS_SECRET and TUYA_BASE_URL");
    if (!uid) throw new Error("Set TUYA_APP_UID to the linked Tuya app user id before syncing meters");
    devices = await listUserDevices({ creds }, uid);
  }

  const result: SyncMetersResult = { created: 0, updated: 0, skipped: 0, devices: [] };

  for (const device of devices) {
    if (device.productId && device.productId !== TUYA_METER_PRODUCT_ID) {
      result.skipped += 1;
      result.devices.push({
        id: device.id,
        name: device.name,
        online: device.online,
        action: "skipped",
        reason: `product ${device.productId} is not the estate meter`,
      });
      continue;
    }

    const existing = await prisma.meter.findFirst({
      where: { OR: [{ tuyaDeviceId: device.id }, { meterNumber: device.id }] },
    });

    if (existing) {
      await prisma.meter.update({
        where: { id: existing.id },
        data: {
          vendType: "TUYA",
          tuyaDeviceId: device.id,
          lastOnline: device.online,
          lastStatusAt: new Date(),
          // Keep an admin-edited label; fill it only when empty.
          label: existing.label || device.name,
        },
      });
      result.updated += 1;
      result.devices.push({ id: device.id, name: device.name, online: device.online, action: "updated" });
      continue;
    }

    await prisma.meter.create({
      data: {
        meterNumber: device.id,
        label: device.name,
        companyId: opts.companyId,
        vendType: "TUYA",
        tuyaDeviceId: device.id,
        lastOnline: device.online,
        lastStatusAt: new Date(),
        // unitId left null: admin maps the meter to a unit.
      },
    });
    result.created += 1;
    result.devices.push({ id: device.id, name: device.name, online: device.online, action: "created" });
  }

  return result;
}
