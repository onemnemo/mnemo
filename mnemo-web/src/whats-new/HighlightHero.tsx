import { ArtFrame } from "./ArtFrame"
import { HighlightClip } from "./HighlightClip"
import type { HighlightMedia } from "./highlights"

export function HighlightHero({ media, active }: { media: HighlightMedia; active: boolean }) {
  if (media.kind === "video") return <HighlightClip media={media} active={active} />
  if (media.art) return <ArtFrame media={media} playing={false} />
  return <img src={media.src} alt={media.alt} className="size-full object-cover" />
}
