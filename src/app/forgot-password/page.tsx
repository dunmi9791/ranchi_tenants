"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { Nav } from "@/components/Nav";

export default function ForgotPasswordPage() {
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("error")) setError(params.get("error"));
    if (params.get("sent")) setSent(true);
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const res = await fetch("/api/auth/forgot-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: fd.get("email") }),
    });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (res.ok) setSent(true);
    else setError(data.error || "Something went wrong");
  }

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-md px-4 py-12">
        <h1 className="text-2xl font-bold">Reset your password</h1>
        {sent ? (
          <div className="mt-6 rounded-xl border bg-white p-6 text-sm shadow-sm">
            <p>
              If an account exists for that email, we&apos;ve sent a reset link by email (and SMS if your phone
              number is on file). The link expires in 30 minutes.
            </p>
            <p className="mt-3 text-slate-600">
              Nothing arrived? Check your spam folder, or ask your property manager to reset your password.
            </p>
          </div>
        ) : (
          <>
            <p className="mt-1 text-sm text-slate-600">
              Enter the email you log in with and we&apos;ll send you a link to choose a new password.
            </p>
            <form
              method="post"
              action="/api/auth/forgot-password"
              onSubmit={onSubmit}
              className="mt-6 space-y-4 rounded-xl border bg-white p-6 shadow-sm"
            >
              <label className="block text-sm">
                <span className="font-medium">Email</span>
                <input
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
                />
              </label>
              {error && <p className="text-sm text-red-600">{error}</p>}
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-md bg-emerald-600 py-2 font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {loading ? "Sending…" : "Send reset link"}
              </button>
            </form>
          </>
        )}
        <p className="mt-4 text-center text-sm text-slate-600">
          <Link href="/login" className="text-emerald-700 underline">
            Back to log in
          </Link>
        </p>
      </main>
    </div>
  );
}
