import type { HighlightMedia } from "./highlights"

export function ArtFrame({ media, playing }: { media: HighlightMedia; playing: boolean }) {
  if (!media.art) return null
  return (
    <div role="img" aria-label={media.alt} className="size-full">
      {media.art(playing)}
    </div>
  )
}
