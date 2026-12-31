import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { syncTuyaMeters } from "@/lib/tuya-sync";

const schema = z.object({ companyId: z.string().min(1) });

/** Import Tuya Device IDs from the linked app user. Does not assign units or tenants. */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session.user || session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const body = schema.parse(await req.json());
    const result = await syncTuyaMeters({ companyId: body.companyId });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    }
    console.error("[Admin] Tuya meter sync failed", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Sync failed" }, { status: 502 });
  }
}
