"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { Nav } from "@/components/Nav";

type PropertyChoice = {
  id: string;
  name: string;
  units: { id: string; name: string }[];
};

export function RegisterForm({ properties }: { properties: PropertyChoice[] }) {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: fd.get("name"),
        email: fd.get("email"),
        password: fd.get("password"),
        phone: fd.get("phone") || undefined,
        message: fd.get("message") || undefined,
        unitId: fd.get("unitId") || undefined,
      }),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(data.error || "Registration failed");
      return;
    }
    setDone(true);
  }

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-md px-4 py-12">
        <h1 className="text-2xl font-bold">Register</h1>
        <p className="mt-1 text-sm text-slate-600">
          Your property manager will review this and add your lease before you can log in.
        </p>
        {done ? (
          <p className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            Registration received. You can log in after your property manager approves your lease.
          </p>
        ) : (
          <form method="post" action="/api/auth/register" onSubmit={onSubmit} className="mt-6 space-y-4 rounded-xl border bg-white p-6 shadow-sm">
            <label className="block text-sm">
              <span className="font-medium">Name</span>
              <input name="name" required minLength={2} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            <label className="block text-sm">
              <span className="font-medium">Email</span>
              <input name="email" type="email" required className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            <label className="block text-sm">
              <span className="font-medium">Password</span>
              <input name="password" type="password" required minLength={6} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            <label className="block text-sm">
              <span className="font-medium">Phone (optional)</span>
              <input name="phone" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            <label className="block text-sm">
              <span className="font-medium">Apartment (optional)</span>
              <select name="unitId" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2">
                <option value="">Not sure yet</option>
                {properties.map((p) => (
                  <optgroup key={p.id} label={p.name}>
                    {p.units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-medium">Message (optional)</span>
              <textarea name="message" maxLength={500} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
            </label>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-md bg-emerald-600 py-2 font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {loading ? "Submitting…" : "Register"}
            </button>
          </form>
        )}
        <p className="mt-4 text-center text-sm text-slate-600">
          Already registered?{" "}
          <Link href="/login" className="text-emerald-700 underline">
            Log in
          </Link>
        </p>
      </main>
    </div>
  );
}
