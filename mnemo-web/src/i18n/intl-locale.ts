export function intlLocale(language: string): string {
  // Norwegian Bokmål needs a region tag for Intl.
  return language === "nb" ? "nb-NO" : language
}
