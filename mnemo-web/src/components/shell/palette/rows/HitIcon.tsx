import { AppIcon } from "@/components/icon/AppIcon"
import type { Hit } from "@/search/types"

export function HitIcon({ hit, size = 17 }: { hit: Hit; size?: number }) {
  if ((hit.kind === "note" || hit.kind === "database") && hit.emoji) {
    return (
      <span aria-hidden className="select-none leading-none" style={{ fontSize: size - 3 }}>
        {hit.emoji}
      </span>
    )
  }
  return hit.icon ? <AppIcon name={hit.icon} size={size} /> : null
}
