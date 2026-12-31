"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { Nav } from "@/components/Nav";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setToken(params.get("token") ?? "");
    if (params.get("error")) setError(params.get("error"));
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (fd.get("password") !== fd.get("confirmPassword")) {
      setError("Passwords don't match");
      return;
    }
    setLoading(true);
    setError(null);
    const res = await fetch("/api/auth/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: fd.get("token"), password: fd.get("password") }),
    });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (res.ok) router.push("/login?reset=1");
    else setError(data.error || "Couldn't reset password");
  }

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-md px-4 py-12">
        <h1 className="text-2xl font-bold">Choose a new password</h1>
        <form
          method="post"
          action="/api/auth/reset-password"
          onSubmit={onSubmit}
          className="mt-6 space-y-4 rounded-xl border bg-white p-6 shadow-sm"
        >
          <input type="hidden" name="token" value={token} />
          {(
            [
              ["password", "New password (at least 8 characters)"],
              ["confirmPassword", "Confirm new password"],
            ] as const
          ).map(([name, label]) => (
            <label key={name} className="block text-sm">
              <span className="font-medium">{label}</span>
              <input
                name={name}
                type="password"
                required
                minLength={8}
                maxLength={100}
                autoComplete="new-password"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
              />
            </label>
          ))}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-emerald-600 py-2 font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {loading ? "Saving…" : "Set new password"}
          </button>
        </form>
        <p className="mt-4 text-center text-sm text-slate-600">
          <Link href="/forgot-password" className="text-emerald-700 underline">
            Request a new link
          </Link>
        </p>
      </main>
    </div>
  );
}
