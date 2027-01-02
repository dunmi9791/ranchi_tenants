import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { normalizeOptional, stronPowerCredentialError } from "@/lib/company";

async function assertAdmin() {
  const session = await getSession();
  if (!session.user || session.user.role !== "ADMIN") return null;
  return session;
}

const updateSchema = z.object({
  name: z.string().min(2).optional(),
  vendType: z.enum(["STRONPOWER", "TUYA"]).optional(),
  stronBaseUrl: z.string().optional().or(z.literal("")),
  stronCompanyName: z.string().optional().or(z.literal("")),
  stronUsername: z.string().optional().or(z.literal("")),
  /** Blank keeps the saved password */
  stronPassword: z.string().optional(),
  nairaPerKwh: z.number().positive().max(1_000_000).optional(),
});

/** Update a company's price, vend type, or StronPower credentials. Password is never returned. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await assertAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { id } = await params;
  const parsed = updateSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  const existing = await prisma.company.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Company not found" }, { status: 404 });

  const vendType = parsed.data.vendType ?? existing.vendType;
  const stronBaseUrl =
    parsed.data.stronBaseUrl === undefined ? existing.stronBaseUrl : normalizeOptional(parsed.data.stronBaseUrl);
  if (vendType === "STRONPOWER" && stronBaseUrl) {
    try {
      new URL(stronBaseUrl);
    } catch {
      return NextResponse.json({ error: "StronPower base URL is invalid" }, { status: 400 });
    }
  }
  const fields = {
    vendType,
    stronBaseUrl,
    stronCompanyName:
      parsed.data.stronCompanyName === undefined
        ? existing.stronCompanyName
        : normalizeOptional(parsed.data.stronCompanyName),
    stronUsername:
      parsed.data.stronUsername === undefined ? existing.stronUsername : normalizeOptional(parsed.data.stronUsername),
    stronPassword:
      parsed.data.stronPassword === undefined || parsed.data.stronPassword === ""
        ? existing.stronPassword
        : parsed.data.stronPassword,
  };
  const credError = stronPowerCredentialError(fields);
  if (credError) return NextResponse.json({ error: credError }, { status: 400 });

  if (vendType === "TUYA") {
    const stronMeters = await prisma.meter.count({ where: { companyId: id, vendType: "STRONPOWER" } });
    if (stronMeters > 0) {
      return NextResponse.json(
        { error: "Move or convert this company's StronPower meters before making it Tuya-only" },
        { status: 400 }
      );
    }
  }

  const company = await prisma.company.update({
    where: { id },
    data: {
      name: parsed.data.name?.trim(),
      nairaPerKwh: parsed.data.nairaPerKwh,
      ...fields,
    },
    select: { id: true, name: true, vendType: true, nairaPerKwh: true },
  });
  if (parsed.data.nairaPerKwh != null) {
    console.log(`[Admin] ${session.user!.email} set ${company.name} price to ₦${company.nairaPerKwh}/kWh`);
  }
  return NextResponse.json({ company });
}
