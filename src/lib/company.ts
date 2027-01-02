import type { Company, MeterVendType } from "@prisma/client";

export type CompanyVendType = MeterVendType;

export type StronPowerFields = {
  stronBaseUrl?: string | null;
  stronCompanyName?: string | null;
  stronUsername?: string | null;
  stronPassword?: string | null;
};

export function hasStronPowerCredentials(company: StronPowerFields): boolean {
  return Boolean(
    company.stronBaseUrl?.trim() &&
      company.stronCompanyName?.trim() &&
      company.stronUsername?.trim() &&
      company.stronPassword?.trim()
  );
}

/** Null when the company can vend; otherwise a message for the admin or purchase failure. */
export function stronPowerCredentialError(company: StronPowerFields & { vendType?: CompanyVendType }): string | null {
  if (company.vendType === "TUYA") return null;
  if (hasStronPowerCredentials(company)) return null;
  return "This company needs a StronPower URL, company name, username and password";
}

export function companyMeterVendError(
  company: { vendType: CompanyVendType } & StronPowerFields,
  meterVendType: CompanyVendType
): string | null {
  if (company.vendType === "TUYA" && meterVendType === "STRONPOWER") {
    return "A Tuya-only company cannot have StronPower meters";
  }
  if (meterVendType === "STRONPOWER" && !hasStronPowerCredentials(company)) {
    return "This company has no StronPower credentials, so it cannot have a StronPower meter";
  }
  return null;
}

export function defaultMeterVendType(company: { vendType: CompanyVendType }): CompanyVendType {
  return company.vendType === "TUYA" ? "TUYA" : "STRONPOWER";
}

export function stronCredsFromCompany(company: Pick<Company, "stronBaseUrl" | "stronCompanyName" | "stronUsername" | "stronPassword">) {
  const error = stronPowerCredentialError({ ...company, vendType: "STRONPOWER" });
  if (error) throw new Error(error);
  return {
    stronBaseUrl: company.stronBaseUrl!,
    stronCompanyName: company.stronCompanyName!,
    stronUsername: company.stronUsername!,
    stronPassword: company.stronPassword!,
  };
}

export function normalizeOptional(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}
