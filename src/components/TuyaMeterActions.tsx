"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function TuyaMeterActions({ meterId }: { meterId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [kwh, setKwh] = useState("1");
  const [msg, setMsg] = useState<string | null>(null);

  async function refresh() {
    setBusy(true);
    setMsg(null);
    const res = await fetch(`/api/meters/${meterId}/status`);
    const data = await res.json();
    setBusy(false);
    setMsg(res.ok ? "Status refreshed" : data.error || "Refresh failed");
    router.refresh();
  }

  async function credit() {
    const amount = Number(kwh);
    if (!(amount > 0)) {
      setMsg("Enter kWh to credit");
      return;
    }
    if (!confirm(`Credit ${amount} kWh to this Tuya meter? This adds to the remaining balance.`)) return;
    setBusy(true);
    setMsg(null);
    const res = await fetch(`/api/admin/meters/${meterId}/credit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kwhAmount: amount }),
    });
    const data = await res.json();
    setBusy(false);
    setMsg(res.ok ? `Credited ${amount} kWh` : data.error || "Credit failed");
    router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap justify-end gap-1">
        <button
          type="button"
          onClick={refresh}
          disabled={busy}
          className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200 disabled:opacity-60"
        >
          Refresh
        </button>
        <input
          type="number"
          min={0.01}
          step={0.01}
          value={kwh}
          onChange={(e) => setKwh(e.target.value)}
          className="w-16 rounded-md border border-slate-300 px-1 py-1 text-xs"
        />
        <button
          type="button"
          onClick={credit}
          disabled={busy}
          className="rounded-md bg-emerald-600 px-2 py-1 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          Credit
        </button>
      </div>
      {msg && <p className="text-xs text-slate-600">{msg}</p>}
    </div>
  );
}

export function TuyaSyncButton({ companies }: { companies: { id: string; name: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? "");

  async function sync() {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/admin/meters/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ companyId }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setMsg(data.error || "Sync failed");
      return;
    }
    setMsg(`Synced: ${data.created} new, ${data.updated} updated, ${data.skipped} skipped. Map each meter to a unit.`);
    router.refresh();
  }

  return (
    <div className="rounded-xl border bg-white p-4 shadow-sm">
      <h2 className="text-lg font-semibold">Sync Tuya meters</h2>
      <p className="mt-1 text-sm text-slate-600">
        Imports Device IDs from the linked Tuya app account. Meters are left unassigned so you can map each one to a unit.
        Tenant names are not inferred from device names.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          value={companyId}
          onChange={(e) => setCompanyId(e.target.value)}
          className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        >
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={sync}
          disabled={busy || !companyId}
          className="rounded-md bg-slate-800 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-60"
        >
          {busy ? "Syncing…" : "Sync meters"}
        </button>
      </div>
      {msg && <p className="mt-2 text-sm text-slate-700">{msg}</p>}
    </div>
  );
}
