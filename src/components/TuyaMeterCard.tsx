import { Badge } from "@/components/Badge";
import { LOW_BALANCE_KWH, isLowBalance } from "@/lib/meter-driver";

export type TuyaMeterView = {
  id: string;
  meterNumber: string;
  label: string | null;
  lastBalanceKwh: number | null;
  lastTotalKwh: number | null;
  lastVoltageV: number | null;
  lastCurrentA: number | null;
  lastPowerW: number | null;
  lastRelayOn: boolean | null;
  lastOnline: boolean | null;
  lastStatusAt: Date | string | null;
};

function fmt(n: number | null | undefined, digits = 2, unit = "") {
  if (n == null) return "—";
  return `${n.toFixed(digits)}${unit}`;
}

function fmtWhen(value: Date | string | null) {
  if (!value) return "never";
  const d = typeof value === "string" ? new Date(value) : value;
  return d.toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

export function TuyaMeterCard({ meter }: { meter: TuyaMeterView }) {
  const low = isLowBalance(meter.lastBalanceKwh);
  return (
    <div className={`rounded-xl border p-4 shadow-sm ${low ? "border-amber-300 bg-amber-50" : "bg-white"}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs uppercase text-slate-500">Tuya meter</p>
          <p className="text-lg font-semibold">{meter.label || meter.meterNumber}</p>
          <p className="font-mono text-xs text-slate-500">{meter.meterNumber}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          {meter.lastOnline == null ? (
            <Badge tone="slate">Unknown</Badge>
          ) : meter.lastOnline ? (
            <Badge tone="green">Online</Badge>
          ) : (
            <Badge tone="red">Offline</Badge>
          )}
          {low && <Badge tone="amber">Low balance</Badge>}
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt className="text-slate-500">Balance</dt>
        <dd className="text-right font-semibold">{fmt(meter.lastBalanceKwh, 2, " kWh")}</dd>
        <dt className="text-slate-500">Total used</dt>
        <dd className="text-right">{fmt(meter.lastTotalKwh, 2, " kWh")}</dd>
        <dt className="text-slate-500">Voltage</dt>
        <dd className="text-right">{fmt(meter.lastVoltageV, 1, " V")}</dd>
        <dt className="text-slate-500">Current</dt>
        <dd className="text-right">{fmt(meter.lastCurrentA, 3, " A")}</dd>
        <dt className="text-slate-500">Power</dt>
        <dd className="text-right">{fmt(meter.lastPowerW, 0, " W")}</dd>
        <dt className="text-slate-500">Relay</dt>
        <dd className="text-right">{meter.lastRelayOn == null ? "—" : meter.lastRelayOn ? "On" : "Off"}</dd>
      </dl>
      <p className="mt-2 text-xs text-slate-500">Last updated {fmtWhen(meter.lastStatusAt)}</p>
      {low && (
        <p className="mt-2 text-sm text-amber-900">
          Balance is below {LOW_BALANCE_KWH} kWh. Top up soon so the meter does not cut off.
        </p>
      )}
    </div>
  );
}
