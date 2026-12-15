import type { useT } from "@/i18n/useT"
import type { Hit } from "@/search/types"

// The placeholder is filled in only for display. Typing it then does not match every page without a title.
export function hitTitle(hit: Hit, t: ReturnType<typeof useT>): string {
  return hit.title.trim() || t("Notes", "Untitled")
}
