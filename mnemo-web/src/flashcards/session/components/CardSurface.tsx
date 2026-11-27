import type { CardDto } from "@/api/types"

import { occlusionOf } from "@/flashcards/occlusion/card"
import { OcclusionSurface } from "@/flashcards/occlusion/OcclusionSurface"

import { SlabCard } from "./card/SlabCard"

export interface CardSurfaceProps {
  card: CardDto
  revealed: boolean
  canUndo: boolean
  /** View state of an image occlusion card's masks; the page owns it so the M key can reach it. */
  showMasks?: boolean
  onToggleMasks?: () => void
  onReveal: () => void
  onEdit: () => void
  onFlag: () => void
  onUndo: () => void
}

/** Picks the surface for the card: image occlusion has its own, everything else draws as a slab. */
export function CardSurface(props: CardSurfaceProps) {
  const occlusion = occlusionOf(props.card)
  if (occlusion) return <OcclusionSurface key={props.card.id} {...props} occlusion={occlusion} />
  return (
    <SlabCard
      card={props.card}
      revealed={props.revealed}
      canUndo={props.canUndo}
      onReveal={props.onReveal}
      onEdit={props.onEdit}
      onFlag={props.onFlag}
      onUndo={props.onUndo}
    />
  )
}
