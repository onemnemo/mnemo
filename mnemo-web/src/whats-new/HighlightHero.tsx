import { HighlightClip } from "./HighlightClip"
import type { HighlightMedia } from "./highlights"

export function HighlightHero({ media, active }: { media: HighlightMedia; active: boolean }) {
  if (media.kind === "video") return <HighlightClip media={media} active={active} />
  return <img src={media.src} alt={media.alt} className="size-full object-cover" />
}
