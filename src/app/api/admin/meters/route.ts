import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { isIpv4 } from "@/lib/cidr";
import { encryptLocalKey, omitMeterSecrets } from "@/lib/local-key";
import { companyMeterVendError, defaultMeterVendType } from "@/lib/company";

async function assertAdmin() {
  const session = await getSession();
  if (!session.user || session.user.role !== "ADMIN") return null;
  return session;
}

export async function GET() {
  if (!(await assertAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const meters = await prisma.meter.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      company: { select: { id: true, name: true, vendType: true } },
      unit: { select: { id: true, name: true, property: { select: { id: true, name: true } } } },
      site: { select: { id: true, name: true, driver: true } },
    },
  });
  return NextResponse.json({ meters: meters.map(omitMeterSecrets) });
}

const schema = z.object({
  meterNumber: z.string().min(5),
  label: z.string().optional(),
  companyId: z.string().min(1),
  /** Unit the meter supplies; "" = not installed in a unit */
  unitId: z.string().optional().or(z.literal("")),
  vendType: z.enum(["STRONPOWER", "TUYA"]).optional(),
  tuyaDeviceId: z.string().optional().or(z.literal("")),
  siteId: z.string().optional().or(z.literal("")),
  localIp: z.string().optional().or(z.literal("")),
  localProtocolVersion: z.string().optional().or(z.literal("")),
  driver: z.enum(["CLOUD", "LOCAL", ""]).optional(),
  /** Plaintext local_key; stored encrypted. Blank on edit keeps the saved key. */
  localKey: z.string().optional(),
});

function tuyaFields(
  vendType: "STRONPOWER" | "TUYA" | undefined,
  tuyaDeviceId: string | undefined,
  fallback: "STRONPOWER" | "TUYA" = "STRONPOWER"
) {
  const type = vendType ?? fallback;
  const deviceId = tuyaDeviceId?.trim() || null;
  if (type === "TUYA" && !deviceId) return { error: "Tuya meters need a Device ID" };
  if (deviceId && !/^[a-zA-Z0-9]+$/.test(deviceId)) return { error: "Tuya Device ID looks invalid" };
  return { vendType: type, tuyaDeviceId: type === "TUYA" ? deviceId : null };
}

function lanFields(body: {
  siteId?: string;
  localIp?: string;
  localProtocolVersion?: string;
  driver?: "CLOUD" | "LOCAL" | "";
  localKey?: string;
}) {
  const localIp = body.localIp?.trim() || null;
  if (localIp && !isIpv4(localIp)) return { error: "Local IP must be an IPv4 address" };
  const version = body.localProtocolVersion?.trim() || null;
  if (version && !/^\d\.\d$/.test(version)) return { error: "Local protocol version should look like 3.3, 3.4 or 3.5" };
  const driver = body.driver === "CLOUD" || body.driver === "LOCAL" ? body.driver : null;
  let localKeyEncrypted: string | undefined;
  if (body.localKey && body.localKey.trim()) {
    localKeyEncrypted = encryptLocalKey(body.localKey.trim());
  }
  return {
    siteId: body.siteId === undefined ? undefined : body.siteId || null,
    localIp,
    localProtocolVersion: version,
    driver,
    localKeyEncrypted,
  };
}

const patchSchema = schema.partial().extend({ id: z.string().min(1) });

/**
 * A meter is vended through its company's StronPower account, so it can only be placed in a
 * unit of a property under that same company. Returns an error message, or null if fine.
 */
async function unitError(unitId: string, companyId: string): Promise<string | null> {
  const unit = await prisma.unit.findUnique({
    where: { id: unitId },
    select: { property: { select: { companyId: true, name: true } } },
  });
  if (!unit) return "Unit not found";
  if (unit.property.companyId !== companyId) {
    return `${unit.property.name} belongs to a different company than this meter`;
  }
  return null;
}

export async function PATCH(req: Request) {
  if (!(await assertAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const body = patchSchema.parse(await req.json());
    const existing = await prisma.meter.findUnique({ where: { id: body.id } });
    if (!existing) {
      return NextResponse.json({ error: "Meter not found" }, { status: 404 });
    }

    const companyId = body.companyId || existing.companyId;
    const unitId = body.unitId === undefined ? existing.unitId : body.unitId || null;
    if (unitId) {
      const error = await unitError(unitId, companyId);
      if (error) return NextResponse.json({ error }, { status: 400 });
    }

    const company = await prisma.company.findUnique({ where: { id: companyId } });
    if (!company) return NextResponse.json({ error: "Company not found" }, { status: 404 });

    const tuya = tuyaFields(
      body.vendType ?? existing.vendType,
      body.tuyaDeviceId === undefined ? existing.tuyaDeviceId ?? "" : body.tuyaDeviceId,
      defaultMeterVendType(company)
    );
    if ("error" in tuya) return NextResponse.json({ error: tuya.error }, { status: 400 });
    const vendError = companyMeterVendError(company, tuya.vendType);
    if (vendError) return NextResponse.json({ error: vendError }, { status: 400 });

    const lan = lanFields(body);
    if ("error" in lan) return NextResponse.json({ error: lan.error }, { status: 400 });

    const meter = await prisma.meter.update({
      where: { id: body.id },
      data: {
        meterNumber: body.meterNumber,
        label: body.label,
        companyId: body.companyId,
        unitId,
        vendType: tuya.vendType,
        tuyaDeviceId: tuya.tuyaDeviceId,
        siteId: lan.siteId === undefined ? existing.siteId : lan.siteId,
        localIp: body.localIp === undefined ? existing.localIp : lan.localIp,
        localProtocolVersion:
          body.localProtocolVersion === undefined ? existing.localProtocolVersion : lan.localProtocolVersion,
        driver: body.driver === undefined ? existing.driver : lan.driver,
        ...(lan.localKeyEncrypted ? { localKeyEncrypted: lan.localKeyEncrypted } : {}),
      },
    });
    return NextResponse.json({ meter: omitMeterSecrets(meter) });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    }
    console.error("[Admin] meter update failed");
    return NextResponse.json({ error: "Update failed" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  if (!(await assertAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const body = schema.parse(await req.json());
    if (body.unitId) {
      const error = await unitError(body.unitId, body.companyId);
      if (error) return NextResponse.json({ error }, { status: 400 });
    }

    const company = await prisma.company.findUnique({ where: { id: body.companyId } });
    if (!company) return NextResponse.json({ error: "Company not found" }, { status: 404 });

    const tuya = tuyaFields(body.vendType, body.tuyaDeviceId, defaultMeterVendType(company));
    if ("error" in tuya) return NextResponse.json({ error: tuya.error }, { status: 400 });
    const vendError = companyMeterVendError(company, tuya.vendType);
    if (vendError) return NextResponse.json({ error: vendError }, { status: 400 });

    const lan = lanFields(body);
    if ("error" in lan) return NextResponse.json({ error: lan.error }, { status: 400 });

    const meter = await prisma.meter.create({
      data: {
        meterNumber: body.meterNumber,
        label: body.label,
        companyId: body.companyId,
        unitId: body.unitId || null,
        vendType: tuya.vendType,
        tuyaDeviceId: tuya.tuyaDeviceId,
        siteId: lan.siteId ?? null,
        localIp: lan.localIp,
        localProtocolVersion: lan.localProtocolVersion,
        driver: lan.driver,
        localKeyEncrypted: lan.localKeyEncrypted ?? null,
      },
    });
    return NextResponse.json({ meter: omitMeterSecrets(meter) }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    }
    console.error("[Admin] meter create failed");
    return NextResponse.json({ error: "Create failed" }, { status: 500 });
  }
}
