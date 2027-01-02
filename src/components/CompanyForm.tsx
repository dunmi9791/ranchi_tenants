"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";

export function CompanyForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [vendType, setVendType] = useState<"STRONPOWER" | "TUYA">("STRONPOWER");

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setLoading(true);
    setError(null);
    const fd = new FormData(form);
    const res = await fetch("/api/admin/companies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: fd.get("name"),
        vendType,
        stronBaseUrl: vendType === "STRONPOWER" ? fd.get("stronBaseUrl") : "",
        stronCompanyName: vendType === "STRONPOWER" ? fd.get("stronCompanyName") : "",
        stronUsername: vendType === "STRONPOWER" ? fd.get("stronUsername") : "",
        stronPassword: vendType === "STRONPOWER" ? fd.get("stronPassword") : "",
        nairaPerKwh: Number(fd.get("nairaPerKwh")),
      }),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(data.error || "Failed");
      return;
    }
    form.reset();
    setVendType("STRONPOWER");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3 rounded-xl border bg-white p-5 shadow-sm sm:grid-cols-2">
      <h2 className="sm:col-span-2 text-lg font-semibold">Add company</h2>
      <label className="block text-sm">
        <span className="font-medium">Display name</span>
        <input name="name" required className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
      </label>
      <label className="block text-sm">
        <span className="font-medium">Vend type</span>
        <select
          value={vendType}
          onChange={(e) => setVendType(e.target.value as "STRONPOWER" | "TUYA")}
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
        >
          <option value="STRONPOWER">StronPower (STS PIN)</option>
          <option value="TUYA">Tuya only</option>
        </select>
      </label>
      {vendType === "STRONPOWER" && (
        <>
          <label className="block text-sm">
            <span className="font-medium">StronPower base URL</span>
            <input name="stronBaseUrl" type="url" required className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
          </label>
          <label className="block text-sm">
            <span className="font-medium">Stron Companyname</span>
            <input name="stronCompanyName" required className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
          </label>
          <label className="block text-sm">
            <span className="font-medium">Stron Username</span>
            <input name="stronUsername" required className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
          </label>
          <label className="block text-sm">
            <span className="font-medium">Stron Password</span>
            <input name="stronPassword" type="password" required className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
          </label>
        </>
      )}
      <label className="block text-sm">
        <span className="font-medium">Price (₦/kWh)</span>
        <input name="nairaPerKwh" type="number" required step="0.01" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
      </label>
      {vendType === "TUYA" && (
        <p className="sm:col-span-2 text-sm text-slate-600">
          Tuya-only companies do not need StronPower credentials. Tenants still pay the ₦/kWh price set here.
        </p>
      )}
      {error && <p className="sm:col-span-2 text-sm text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={loading}
        className="sm:col-span-2 rounded-md bg-emerald-600 px-4 py-2 font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
      >
        {loading ? "Saving…" : "Save company"}
      </button>
    </form>
  );
}
