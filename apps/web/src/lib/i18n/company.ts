import type { Locale } from "./config";

export interface CompanyName {
  name: string;
  nameEn?: string | null;
}

export function companyDisplayName(company: CompanyName, locale: Locale): string {
  if (locale === "en") return company.nameEn?.trim() || company.name;
  return company.name;
}

export function contentZhLang(locale: Locale): string | undefined {
  return locale === "en" ? "zh-CN" : undefined;
}

export function companyZhLang(
  locale: Locale,
  nameEn: string | null | undefined,
): string | undefined {
  return locale === "en" && !nameEn ? "zh-CN" : undefined;
}
