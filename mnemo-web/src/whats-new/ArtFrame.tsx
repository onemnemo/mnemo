import type { HighlightMedia } from "./highlights"

/** The drawn art of a highlight, standing in for its picture or clip. */
export function ArtFrame({ media, playing }: { media: HighlightMedia; playing: boolean }) {
  if (!media.art) return null
  return (
    <div role="img" aria-label={media.alt} className="size-full">
      {media.art(playing)}
    </div>
  )
}
