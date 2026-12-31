import { NextResponse } from "next/server";
import { z } from "zod";
import { isFormPost, readBody } from "@/lib/form-post";
import { requestPasswordReset } from "@/lib/password-reset";

const schema = z.object({
  email: z.string().email(),
});

/**
 * Self-service "forgot password". Always answers the same way for a valid email so the
 * response does not reveal whether an account exists.
 */
export async function POST(req: Request) {
  const parsed = schema.safeParse(await readBody(req).catch(() => ({})));
  if (!parsed.success) {
    const error = "Enter a valid email address";
    return isFormPost(req)
      ? new NextResponse(null, {
          status: 303,
          headers: { Location: `/forgot-password?error=${encodeURIComponent(error)}` },
        })
      : NextResponse.json({ error }, { status: 400 });
  }

  try {
    await requestPasswordReset(parsed.data.email, process.env.APP_URL || new URL(req.url).origin);
  } catch (err) {
    console.error("[Auth] forgot-password failed", err);
  }

  return isFormPost(req)
    ? new NextResponse(null, { status: 303, headers: { Location: "/forgot-password?sent=1" } })
    : NextResponse.json({ ok: true });
}
