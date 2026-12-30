import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { normalizeCidr } from "@/lib/cidr";
import { subnetConflict } from "@/lib/sites";

async function assertAdmin() {
  const session = await getSession();
  if (!session.user || session.user.role !== "ADMIN") return null;
  return session;
}

const schema = z.object({
  name: z.string().min(2),
  lanSubnet: z.string().min(1),
  netbirdPeer: z.string().optional().or(z.literal("")),
  notes: z.string().optional().or(z.literal("")),
  driver: z.enum(["CLOUD", "LOCAL"]).optional(),
});

const patchSchema = schema.partial().extend({ id: z.string().min(1) });

export async function GET() {
  if (!(await assertAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const sites = await prisma.site.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { meters: true } } },
  });
  return NextResponse.json({ sites });
}

export async function POST(req: Request) {
  if (!(await assertAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const body = schema.parse(await req.json());
    const lanSubnet = normalizeCidr(body.lanSubnet);
    if (!lanSubnet) return NextResponse.json({ error: "LAN subnet must be an IPv4 CIDR, e.g. 10.10.1.0/24" }, { status: 400 });
    const clash = await subnetConflict(lanSubnet);
    if (clash) return NextResponse.json({ error: clash }, { status: 400 });
    const site = await prisma.site.create({
      data: {
        name: body.name.trim(),
        lanSubnet,
        netbirdPeer: body.netbirdPeer?.trim() || null,
        notes: body.notes?.trim() || null,
        driver: body.driver ?? "CLOUD",
      },
    });
    return NextResponse.json({ site }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    console.error(err);
    return NextResponse.json({ error: "Create failed" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  if (!(await assertAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const body = patchSchema.parse(await req.json());
    const existing = await prisma.site.findUnique({ where: { id: body.id } });
    if (!existing) return NextResponse.json({ error: "Site not found" }, { status: 404 });
    const lanSubnet = body.lanSubnet !== undefined ? normalizeCidr(body.lanSubnet) : existing.lanSubnet;
    if (!lanSubnet) return NextResponse.json({ error: "LAN subnet must be an IPv4 CIDR, e.g. 10.10.1.0/24" }, { status: 400 });
    const clash = await subnetConflict(lanSubnet, existing.id);
    if (clash) return NextResponse.json({ error: clash }, { status: 400 });
    const site = await prisma.site.update({
      where: { id: existing.id },
      data: {
        name: body.name?.trim(),
        lanSubnet,
        netbirdPeer: body.netbirdPeer === undefined ? undefined : body.netbirdPeer.trim() || null,
        notes: body.notes === undefined ? undefined : body.notes.trim() || null,
        driver: body.driver,
      },
    });
    return NextResponse.json({ site });
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    console.error(err);
    return NextResponse.json({ error: "Update failed" }, { status: 500 });
  }
}
