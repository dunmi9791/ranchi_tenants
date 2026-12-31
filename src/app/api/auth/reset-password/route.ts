import { NextResponse } from "next/server";
import { z } from "zod";
import { isFormPost, readBody, toFormRedirect } from "@/lib/form-post";
import { resetPasswordWithToken } from "@/lib/password-reset";

const schema = z.object({
  token: z.string().min(10),
  password: z.string().min(8).max(100),
});

export async function POST(req: Request) {
  const body: Record<string, unknown> = await readBody(req).catch(() => ({}));
  const res = await reset(body);
  if (!isFormPost(req)) return res;
  if (res.ok) return toFormRedirect(res, "/login?reset=1", "/login");

  const token = typeof body.token === "string" ? body.token : "";
  const { error } = await res.json().catch(() => ({ error: "Couldn't reset password" }));
  const location = `/reset-password?token=${encodeURIComponent(token)}&error=${encodeURIComponent(error)}`;
  return new NextResponse(null, { status: 303, headers: { Location: location } });
}

async function reset(body: Record<string, unknown>) {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Password must be 8 to 100 characters" }, { status: 400 });
  }
  try {
    const error = await resetPasswordWithToken(parsed.data.token, parsed.data.password);
    if (error) return NextResponse.json({ error }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[Auth] reset-password failed", err);
    return NextResponse.json({ error: "Couldn't reset password" }, { status: 500 });
  }
}
