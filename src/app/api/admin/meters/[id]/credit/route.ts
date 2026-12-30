import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { manualCreditMeter } from "@/lib/tuya-credit";

const schema = z.object({
  kwhAmount: z.number().positive().max(9999.99),
  idempotencyKey: z.string().min(8).max(80).optional(),
});

/** Admin-only manual credit of a Tuya meter. Never exposed to tenants. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session.user || session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { id } = await params;
  try {
    const body = schema.parse(await req.json());
    const idempotencyKey = body.idempotencyKey ?? `manual_${randomBytes(12).toString("hex")}`;
    console.log(`[Admin] ${session.user.email} manual Tuya credit ${body.kwhAmount} kWh on meter ${id}`);
    const result = await manualCreditMeter({
      meterId: id,
      kwhAmount: body.kwhAmount,
      adminId: session.user.id,
      idempotencyKey,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error ?? "Credit failed", credit: result.credit }, { status: 502 });
    }
    return NextResponse.json({ credit: result.credit });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    }
    return NextResponse.json({ error: err instanceof Error ? err.message : "Credit failed" }, { status: 500 });
  }
}
