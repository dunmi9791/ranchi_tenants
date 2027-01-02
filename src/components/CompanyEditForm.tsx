"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";

export function CompanyEditForm({
  company,
}: {
  company: {
    id: string;
    name: string;
    vendType: "STRONPOWER" | "TUYA";
    stronBaseUrl: string | null;
    stronCompanyName: string | null;
    stronUsername: string | null;
  };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [vendType, setVendType] = useState(company.vendType);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const res = await fetch(`/api/admin/companies/${company.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: fd.get("name"),
        vendType,
        stronBaseUrl: vendType === "STRONPOWER" ? fd.get("stronBaseUrl") : "",
        stronCompanyName: vendType === "STRONPOWER" ? fd.get("stronCompanyName") : "",
        stronUsername: vendType === "STRONPOWER" ? fd.get("stronUsername") : "",
        stronPassword: vendType === "STRONPOWER" ? fd.get("stronPassword") || "" : "",
      }),
    });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setError(data.error || "Failed");
      return;
    }
    setOpen(false);
    router.refresh();
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
      >
        Edit
      </button>
    );
  }

  return (
    <form onSubmit={onSubmit} className="mt-2 grid gap-2 rounded-md border bg-slate-50 p-3 text-xs">
      <input name="name" defaultValue={company.name} required className="rounded-md border border-slate-300 px-2 py-1" />
      <select
        value={vendType}
        onChange={(e) => setVendType(e.target.value as "STRONPOWER" | "TUYA")}
        className="rounded-md border border-slate-300 px-2 py-1"
      >
        <option value="STRONPOWER">StronPower</option>
        <option value="TUYA">Tuya only</option>
      </select>
      {vendType === "STRONPOWER" && (
        <>
          <input name="stronBaseUrl" type="url" defaultValue={company.stronBaseUrl ?? ""} required placeholder="StronPower URL" className="rounded-md border border-slate-300 px-2 py-1" />
          <input name="stronCompanyName" defaultValue={company.stronCompanyName ?? ""} required placeholder="Company name" className="rounded-md border border-slate-300 px-2 py-1" />
          <input name="stronUsername" defaultValue={company.stronUsername ?? ""} required placeholder="Username" className="rounded-md border border-slate-300 px-2 py-1" />
          <input name="stronPassword" type="password" placeholder="Password (blank = keep)" className="rounded-md border border-slate-300 px-2 py-1" />
        </>
      )}
      {error && <p className="text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={loading} className="rounded-md bg-emerald-600 px-2 py-1 font-medium text-white">
          {loading ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-md border px-2 py-1">
          Cancel
        </button>
      </div>
    </form>
  );
}
