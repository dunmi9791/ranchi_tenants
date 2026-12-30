/**
 * Driver interface for a prepaid electricity meter.
 * Cloud Tuya is the first implementation; a later LAN (tinytuya-style) driver
 * can replace the cloud calls without changing vending.
 */

export type PhaseReading = {
  voltageV: number;
  currentA: number;
  powerW: number;
};

export type MeterSnapshot = {
  deviceId: string;
  online: boolean | null;
  relayOn: boolean | null;
  prepaidOn: boolean | null;
  /** Remaining prepaid credit, kWh */
  balanceKwh: number | null;
  /** Cumulative energy, kWh */
  totalKwh: number | null;
  voltageV: number | null;
  currentA: number | null;
  powerW: number | null;
  fault: number | null;
  leakageMa: number | null;
  tempC: number | null;
  rawStatus: unknown;
  readAt: Date;
};

export type ChargeResult = {
  ok: boolean;
  response: unknown;
  error?: string;
};

/** Flag meters below this remaining credit in the UI. */
export const LOW_BALANCE_KWH = 5;

export function isLowBalance(balanceKwh: number | null | undefined): boolean {
  return balanceKwh != null && balanceKwh < LOW_BALANCE_KWH;
}

export interface MeterDriver {
  getStatus(deviceId: string): Promise<MeterSnapshot>;
  /**
   * Recharge the meter. `chargeValue` is the native DP integer (kWh × 100).
   * Writing this ADDS to the remaining balance.
   */
  chargeEnergy(deviceId: string, chargeValue: number): Promise<ChargeResult>;
}

export type DriverKind = "CLOUD" | "LOCAL";

/** Meter override, else site default, else cloud. */
export function effectiveDriverKind(meter: {
  driver?: DriverKind | null;
  site?: { driver: DriverKind } | null;
}): DriverKind {
  return meter.driver ?? meter.site?.driver ?? "CLOUD";
}
