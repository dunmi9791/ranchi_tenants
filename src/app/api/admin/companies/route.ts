import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { normalizeOptional, stronPowerCredentialError } from "@/lib/company";

async function assertAdmin() {
  const session = await getSession();
  if (!session.user || session.user.role !== "ADMIN") {
    return null;
  }
  return session;
}

const publicSelect = {
  id: true,
  name: true,
  vendType: true,
  stronBaseUrl: true,
  stronCompanyName: true,
  stronUsername: true,
  nairaPerKwh: true,
  createdAt: true,
  _count: { select: { meters: true, users: true } },
} as const;

export async function GET() {
  if (!(await assertAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const companies = await prisma.company.findMany({
    orderBy: { createdAt: "desc" },
    select: publicSelect,
  });
  return NextResponse.json({ companies });
}

const createSchema = z.object({
  name: z.string().min(2),
  vendType: z.enum(["STRONPOWER", "TUYA"]).optional(),
  stronBaseUrl: z.string().optional().or(z.literal("")),
  stronCompanyName: z.string().optional().or(z.literal("")),
  stronUsername: z.string().optional().or(z.literal("")),
  stronPassword: z.string().optional().or(z.literal("")),
  nairaPerKwh: z.number().positive(),
});

export async function POST(req: Request) {
  if (!(await assertAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const body = createSchema.parse(await req.json());
    const vendType = body.vendType ?? "STRONPOWER";
    const stronBaseUrl = normalizeOptional(body.stronBaseUrl);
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
      stronCompanyName: normalizeOptional(body.stronCompanyName),
      stronUsername: normalizeOptional(body.stronUsername),
      stronPassword: normalizeOptional(body.stronPassword),
    };
    const credError = stronPowerCredentialError(fields);
    if (credError) return NextResponse.json({ error: credError }, { status: 400 });

    const company = await prisma.company.create({
      data: {
        name: body.name.trim(),
        nairaPerKwh: body.nairaPerKwh,
        ...fields,
      },
      select: {
        id: true,
        name: true,
        vendType: true,
        stronBaseUrl: true,
        stronCompanyName: true,
        stronUsername: true,
        nairaPerKwh: true,
      },
    });
    return NextResponse.json({ company }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid input", details: err.flatten() }, { status: 400 });
    }
    console.error(err);
    return NextResponse.json({ error: "Create failed" }, { status: 500 });
  }
}
