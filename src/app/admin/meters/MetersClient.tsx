"use client";

import { useState } from "react";
import { Nav } from "@/components/Nav";
import { SearchBox } from "@/components/SearchBox";
import { MeterForm, type MeterRow, type SiteChoice, type UnitChoice } from "@/components/MeterForm";
import { TuyaMeterActions, TuyaSyncButton } from "@/components/TuyaMeterActions";
import { Badge } from "@/components/Badge";
import { isLowBalance } from "@/lib/meter-driver";
import type { SessionUser } from "@/lib/session";

type AdminMeter = MeterRow & {
  companyName: string;
  unitLabel: string | null;
  tenant: { name: string; email: string } | null;
  lastBalanceKwh: number | null;
  lastOnline: boolean | null;
  lastRelayOn: boolean | null;
  lastVoltageV: number | null;
  lastCurrentA: number | null;
  lastPowerW: number | null;
  lastTotalKwh: number | null;
  lastStatusAt: string | null;
};

export default function MetersClient({
  meters,
  companies,
  units,
  sites,
  user,
  q,
}: {
  meters: AdminMeter[];
  companies: { id: string; name: string; vendType: "STRONPOWER" | "TUYA" }[];
  units: UnitChoice[];
  sites: SiteChoice[];
  user: SessionUser;
  q: string | null;
}) {
  const [editingMeter, setEditingMeter] = useState<MeterRow | null>(null);

  return (
    <div>
      <Nav user={user} />
      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8">
        <div>
          <h1 className="text-2xl font-bold">Meters</h1>
          <p className="text-sm text-slate-600">
            Place each meter in the unit it supplies. The tenant holding that unit&apos;s active lease can buy electricity for it.
            Tuya meters are credited on the breaker after payment; StronPower meters still get an STS PIN.
          </p>
        </div>
        <MeterForm
          companies={companies}
          units={units}
          sites={sites}
          editingMeter={editingMeter}
          onCancel={() => setEditingMeter(null)}
        />
        {companies.length > 0 && <TuyaSyncButton companies={companies} />}
        <SearchBox action="/admin/meters" q={q} placeholder="Search meter number, label, unit, property or tenant…" />
        <div className="overflow-x-auto rounded-xl border bg-white shadow-sm">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Meter</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Label</th>
                <th className="px-3 py-2">Company</th>
                <th className="px-3 py-2">Unit</th>
                <th className="px-3 py-2">Current tenant</th>
                <th className="px-3 py-2">Tuya status</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {meters.map((m) => (
                <tr key={m.id} className="border-b last:border-0 align-top">
                  <td className="px-3 py-2 font-mono">
                    {m.meterNumber}
                    {m.tuyaDeviceId && m.tuyaDeviceId !== m.meterNumber && (
                      <span className="block text-xs text-slate-500">{m.tuyaDeviceId}</span>
                    )}
                  </td>
                  <td className="px-3 py-2">{m.vendType === "TUYA" ? "Tuya" : "StronPower"}</td>
                  <td className="px-3 py-2">{m.label || "—"}</td>
                  <td className="px-3 py-2">{m.companyName}</td>
                  <td className="px-3 py-2">{m.unitLabel ?? <span className="text-slate-400">Not in a unit</span>}</td>
                  <td className="px-3 py-2">
                    {m.tenant ? (
                      <div>
                        <div className="font-medium">{m.tenant.name}</div>
                        <div className="text-xs text-slate-500">{m.tenant.email}</div>
                      </div>
                    ) : (
                      <span className="text-slate-400">{m.unitLabel ? "Vacant" : "—"}</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {m.vendType === "TUYA" ? (
                      <div className="space-y-1">
                        <div className="flex flex-wrap gap-1">
                          {m.lastOnline == null ? (
                            <Badge tone="slate">Unknown</Badge>
                          ) : m.lastOnline ? (
                            <Badge tone="green">Online</Badge>
                          ) : (
                            <Badge tone="red">Offline</Badge>
                          )}
                          {isLowBalance(m.lastBalanceKwh) && <Badge tone="amber">Low balance</Badge>}
                        </div>
                        <div className="text-xs text-slate-600">
                          {m.lastBalanceKwh != null ? `${m.lastBalanceKwh.toFixed(2)} kWh left` : "No reading yet"}
                          {m.lastRelayOn != null ? ` · relay ${m.lastRelayOn ? "on" : "off"}` : ""}
                        </div>
                        <div className="text-xs text-slate-500">
                          {m.lastVoltageV != null ? `${m.lastVoltageV.toFixed(1)} V` : "—"}
                          {m.lastCurrentA != null ? ` · ${m.lastCurrentA.toFixed(3)} A` : ""}
                          {m.lastPowerW != null ? ` · ${m.lastPowerW} W` : ""}
                          {m.lastTotalKwh != null ? ` · ${m.lastTotalKwh.toFixed(2)} kWh total` : ""}
                        </div>
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="flex flex-col items-end gap-2">
                      <button
                        onClick={() => setEditingMeter(m)}
                        className="rounded-md bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
                      >
                        Edit
                      </button>
                      {m.vendType === "TUYA" && <TuyaMeterActions meterId={m.id} />}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}
