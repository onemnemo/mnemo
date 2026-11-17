/** The BCP 47 tag Intl wants for an app language code. */
export function intlLocale(language: string): string {
  return language === "nb" ? "nb-NO" : language
}
