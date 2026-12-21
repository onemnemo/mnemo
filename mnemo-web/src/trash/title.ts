import type { TranslateFn } from "@/i18n/types"

/** The host sends an empty string for something that was never named. */
export function trashTitle(t: TranslateFn, title: string): string {
  return title || t("Notes", "Untitled")
}
