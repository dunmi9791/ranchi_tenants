import { describe, expect, it } from "vitest";
import {
  companyMeterVendError,
  defaultMeterVendType,
  hasStronPowerCredentials,
  stronCredsFromCompany,
  stronPowerCredentialError,
} from "../company";
import { getTariff, quoteForNaira } from "../pricing";

const stron = {
  vendType: "STRONPOWER" as const,
  stronBaseUrl: "https://stronpower.example.com",
  stronCompanyName: "Demo",
  stronUsername: "u",
  stronPassword: "p",
};

const tuyaOnly = {
  vendType: "TUYA" as const,
  stronBaseUrl: null,
  stronCompanyName: null,
  stronUsername: null,
  stronPassword: null,
};

describe("company vend type validation", () => {
  it("requires StronPower credentials only for StronPower companies", () => {
    expect(stronPowerCredentialError(stron)).toBeNull();
    expect(stronPowerCredentialError({ ...stron, stronPassword: "" })).toMatch(/StronPower/);
    expect(stronPowerCredentialError(tuyaOnly)).toBeNull();
    expect(hasStronPowerCredentials(tuyaOnly)).toBe(false);
  });

  it("blocks StronPower meters on a Tuya-only company", () => {
    expect(companyMeterVendError(tuyaOnly, "TUYA")).toBeNull();
    expect(companyMeterVendError(tuyaOnly, "STRONPOWER")).toMatch(/Tuya-only/);
    expect(companyMeterVendError(stron, "STRONPOWER")).toBeNull();
    expect(companyMeterVendError(stron, "TUYA")).toBeNull();
    expect(defaultMeterVendType(tuyaOnly)).toBe("TUYA");
    expect(defaultMeterVendType(stron)).toBe("STRONPOWER");
  });

  it("does not build StronPower creds from a Tuya-only company", () => {
    expect(() => stronCredsFromCompany(tuyaOnly)).toThrow(/StronPower/);
    expect(stronCredsFromCompany(stron).stronUsername).toBe("u");
  });

  it("prices Tuya-only companies from the local nairaPerKwh tariff", () => {
    const tariff = getTariff({ nairaPerKwh: 120 });
    const quote = quoteForNaira(1200, tariff, { serviceFeePercent: 0, serviceFeeFlat: 0, serviceFeeCap: null });
    expect(tariff.unitPrice).toBe(120);
    expect(quote.kwh).toBe(10);
    expect(quote.energyAmount).toBe(1200);
  });
});
