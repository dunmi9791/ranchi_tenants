import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { tenantMetersWhere } from "@/lib/tenancy";
import { refreshMeterStatus } from "@/lib/tuya-credit";

/** Live Tuya status for a meter the caller may see (admin, or tenant with an active lease). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  const meterSelect = {
    id: true,
    vendType: true,
    tuyaDeviceId: true,
    lastBalanceKwh: true,
    lastTotalKwh: true,
    lastVoltageV: true,
    lastCurrentA: true,
    lastPowerW: true,
    lastRelayOn: true,
    lastOnline: true,
    lastStatusAt: true,
  } as const;
  const meter =
    session.user.role === "ADMIN"
      ? await prisma.meter.findUnique({ where: { id }, select: meterSelect })
      : await prisma.meter.findFirst({ where: { id, ...tenantMetersWhere(session.user.id) }, select: meterSelect });
  if (!meter) return NextResponse.json({ error: "Meter not found" }, { status: 404 });
  if (meter.vendType !== "TUYA") {
    return NextResponse.json({ error: "Not a Tuya meter" }, { status: 400 });
  }

  try {
    const snap = await refreshMeterStatus(meter.id);
    return NextResponse.json({ snapshot: snap });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Could not read meter",
        cached: {
          balanceKwh: meter.lastBalanceKwh,
          totalKwh: meter.lastTotalKwh,
          voltageV: meter.lastVoltageV,
          currentA: meter.lastCurrentA,
          powerW: meter.lastPowerW,
          relayOn: meter.lastRelayOn,
          online: meter.lastOnline,
          lastStatusAt: meter.lastStatusAt,
        },
      },
      { status: 502 }
    );
  }
}
