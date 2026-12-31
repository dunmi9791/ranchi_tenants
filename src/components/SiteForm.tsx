"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";

export function SiteForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const res = await fetch("/api/admin/sites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: fd.get("name"),
        lanSubnet: fd.get("lanSubnet"),
        netbirdPeer: fd.get("netbirdPeer") || "",
        notes: fd.get("notes") || "",
        driver: fd.get("driver") || "CLOUD",
      }),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(data.error || "Failed");
      return;
    }
    e.currentTarget.reset();
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3 rounded-xl border bg-white p-5 shadow-sm sm:grid-cols-2">
      <h2 className="sm:col-span-2 text-lg font-semibold">Add site / building LAN</h2>
      <label className="block text-sm">
        <span className="font-medium">Name</span>
        <input name="name" required placeholder="Grateful" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
      </label>
      <label className="block text-sm">
        <span className="font-medium">LAN subnet (CIDR)</span>
        <input name="lanSubnet" required placeholder="10.10.1.0/24" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono" />
      </label>
      <label className="block text-sm">
        <span className="font-medium">NetBird peer name or IP</span>
        <input name="netbirdPeer" placeholder="grateful-gw" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
      </label>
      <label className="block text-sm">
        <span className="font-medium">Driver</span>
        <select name="driver" defaultValue="CLOUD" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2">
          <option value="CLOUD">Cloud (now)</option>
          <option value="LOCAL">Local LAN (later)</option>
        </select>
      </label>
      <label className="block text-sm sm:col-span-2">
        <span className="font-medium">Notes</span>
        <input name="notes" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
      </label>
      {error && <p className="sm:col-span-2 text-sm text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={loading}
        className="rounded-md bg-emerald-600 px-4 py-2 font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
      >
        {loading ? "Saving…" : "Save site"}
      </button>
    </form>
  );
}
