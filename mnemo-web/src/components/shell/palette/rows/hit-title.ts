import type { useT } from "@/i18n/useT"
import type { Hit } from "@/search/types"

// Filled in where it is drawn, so typing the placeholder does not match every page without a title.
export function hitTitle(hit: Hit, t: ReturnType<typeof useT>): string {
  return hit.title.trim() || t("Notes", "Untitled")
}
