import { MOST_CUTOUTS } from "./radial"
import { SCRIM_FILL, scrimPath, type PaneBox } from "./scrim-path"

const PAD = 8

export function RadialScrim({ cutouts }: { cutouts: readonly PaneBox[] }) {
  const holes = cutouts.length > MOST_CUTOUTS ? [] : cutouts
  return (
    <svg className="absolute inset-0 size-full animate-fade-in" aria-hidden>
      <path d={scrimPath(holes, PAD)} fillRule="evenodd" style={{ fill: SCRIM_FILL }} />
    </svg>
  )
}
