"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";

export type MeterRow = {
  id: string;
  meterNumber: string;
  label: string | null;
  companyId: string;
  unitId: string | null;
  vendType: "STRONPOWER" | "TUYA";
  tuyaDeviceId: string | null;
  siteId?: string | null;
  localIp?: string | null;
  localProtocolVersion?: string | null;
  driver?: "CLOUD" | "LOCAL" | null;
  hasLocalKey?: boolean;
};

export type UnitChoice = { id: string; label: string; companyId: string };
export type SiteChoice = { id: string; name: string };

export function MeterForm({
  companies,
  units,
  sites = [],
  editingMeter,
  onCancel,
}: {
  companies: { id: string; name: string; vendType?: "STRONPOWER" | "TUYA" }[];
  units: UnitChoice[];
  sites?: SiteChoice[];
  editingMeter?: MeterRow | null;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [meterNumber, setMeterNumber] = useState("");
  const [label, setLabel] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [unitId, setUnitId] = useState("");
  const [vendType, setVendType] = useState<"STRONPOWER" | "TUYA">("STRONPOWER");
  const [tuyaDeviceId, setTuyaDeviceId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [localIp, setLocalIp] = useState("");
  const [localProtocolVersion, setLocalProtocolVersion] = useState("");
  const [driver, setDriver] = useState("");
  const [localKey, setLocalKey] = useState("");
  const unitChoices = units.filter((u) => u.companyId === companyId);
  const selectedCompany = companies.find((c) => c.id === companyId);
  const tuyaOnlyCompany = selectedCompany?.vendType === "TUYA";

  useEffect(() => {
    if (editingMeter) {
      setMeterNumber(editingMeter.meterNumber);
      setLabel(editingMeter.label || "");
      setCompanyId(editingMeter.companyId);
      setUnitId(editingMeter.unitId || "");
      setVendType(editingMeter.vendType);
      setTuyaDeviceId(editingMeter.tuyaDeviceId || "");
      setSiteId(editingMeter.siteId || "");
      setLocalIp(editingMeter.localIp || "");
      setLocalProtocolVersion(editingMeter.localProtocolVersion || "");
      setDriver(editingMeter.driver || "");
      setLocalKey("");
    } else {
      setMeterNumber("");
      setLabel("");
      setCompanyId(companies[0]?.id || "");
      setUnitId("");
      setVendType(companies[0]?.vendType === "TUYA" ? "TUYA" : "STRONPOWER");
      setTuyaDeviceId("");
      setSiteId("");
      setLocalIp("");
      setLocalProtocolVersion("");
      setDriver("");
      setLocalKey("");
    }
  }, [editingMeter, companies]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const method = editingMeter ? "PATCH" : "POST";
    const body = {
      id: editingMeter?.id,
      meterNumber,
      label: label || undefined,
      companyId,
      unitId: unitChoices.some((u) => u.id === unitId) ? unitId : "",
      vendType: tuyaOnlyCompany ? "TUYA" : vendType,
      tuyaDeviceId: (tuyaOnlyCompany || vendType === "TUYA") ? tuyaDeviceId : "",
      siteId,
      localIp,
      localProtocolVersion,
      driver,
      localKey: localKey || undefined,
    };

    const res = await fetch("/api/admin/meters", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(data.error || "Failed");
      return;
    }

    if (!editingMeter) {
      setMeterNumber("");
      setLabel("");
      setUnitId("");
      setTuyaDeviceId("");
      setLocalKey("");
    }

    if (onCancel) onCancel();
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3 rounded-xl border bg-white p-5 shadow-sm sm:grid-cols-2">
      <h2 className="sm:col-span-2 text-lg font-semibold">{editingMeter ? "Edit meter" : "Add meter"}</h2>
      <label className="block text-sm">
        <span className="font-medium">Meter number</span>
        <input
          name="meterNumber"
          value={meterNumber}
          onChange={(e) => setMeterNumber(e.target.value)}
          required
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
        />
      </label>
      <label className="block text-sm">
        <span className="font-medium">Label</span>
        <input
          name="label"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
        />
      </label>
      <label className="block text-sm">
        <span className="font-medium">Company</span>
        <select
          name="companyId"
          value={companyId}
          onChange={(e) => {
            const next = e.target.value;
            setCompanyId(next);
            if (companies.find((c) => c.id === next)?.vendType === "TUYA") setVendType("TUYA");
          }}
          required
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
        >
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        <span className="font-medium">Unit</span>
        <select
          name="unitId"
          value={unitChoices.some((u) => u.id === unitId) ? unitId : ""}
          onChange={(e) => setUnitId(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
        >
          <option value="">Not in a unit</option>
          {unitChoices.map((u) => (
            <option key={u.id} value={u.id}>
              {u.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        <span className="font-medium">Vend type</span>
        <select
          name="vendType"
          value={tuyaOnlyCompany ? "TUYA" : vendType}
          onChange={(e) => setVendType(e.target.value as "STRONPOWER" | "TUYA")}
          disabled={tuyaOnlyCompany}
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
        >
          {!tuyaOnlyCompany && <option value="STRONPOWER">StronPower (STS PIN)</option>}
          <option value="TUYA">Tuya prepaid breaker</option>
        </select>
      </label>
      {(tuyaOnlyCompany || vendType === "TUYA") && (
        <label className="block text-sm">
          <span className="font-medium">Tuya Device ID</span>
          <input
            name="tuyaDeviceId"
            value={tuyaDeviceId}
            onChange={(e) => setTuyaDeviceId(e.target.value)}
            required
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono"
          />
        </label>
      )}
      {(tuyaOnlyCompany || vendType === "TUYA") && (
        <>
          <label className="block text-sm">
            <span className="font-medium">Site / building LAN</span>
            <select
              value={siteId}
              onChange={(e) => setSiteId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            >
              <option value="">Not assigned</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="font-medium">Driver</span>
            <select
              value={driver}
              onChange={(e) => setDriver(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            >
              <option value="">Inherit from site (default cloud)</option>
              <option value="CLOUD">Cloud</option>
              <option value="LOCAL">Local LAN (later)</option>
            </select>
          </label>
          <label className="block text-sm">
            <span className="font-medium">Local IP</span>
            <input
              value={localIp}
              onChange={(e) => setLocalIp(e.target.value)}
              placeholder="10.10.1.20"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono"
            />
          </label>
          <label className="block text-sm">
            <span className="font-medium">Local protocol version</span>
            <input
              value={localProtocolVersion}
              onChange={(e) => setLocalProtocolVersion(e.target.value)}
              placeholder="3.4"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono"
            />
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="font-medium">Local key {editingMeter?.hasLocalKey ? "(saved — leave blank to keep)" : ""}</span>
            <input
              type="password"
              value={localKey}
              onChange={(e) => setLocalKey(e.target.value)}
              autoComplete="new-password"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono"
            />
          </label>
        </>
      )}
      {error && <p className="sm:col-span-2 text-sm text-red-600">{error}</p>}
      <div className="sm:col-span-2 flex gap-2">
        <button
          type="submit"
          disabled={loading}
          className="flex-1 rounded-md bg-emerald-600 px-4 py-2 font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {loading ? "Saving…" : editingMeter ? "Update meter" : "Save meter"}
        </button>
        {editingMeter && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-slate-300 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
