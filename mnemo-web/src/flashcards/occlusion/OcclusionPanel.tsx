import { useCallback, useRef, useState } from "react"

import type { CardDto, OcclusionDto } from "@/api/types"

import { cardAssetUrl } from "../editor/assets"
import { FIT_VIEW, type View } from "./geometry"
import { useChrome, useColumnRoom, useElementSize, useImageLoad } from "./hooks"
import { boxHeight, stageLayout } from "./layout"
import { OcclusionStage } from "./OcclusionStage"
import { useStageLabel } from "./stage-label"

// Height used when no measured column is around.
const PANEL_MAX_HEIGHT = 320

export function OcclusionPanel({
  card,
  occlusion,
  revealed,
}: {
  card: CardDto
  occlusion: OcclusionDto & { imageAssetId: string }
  revealed: boolean
}) {
  const host = useRef<HTMLDivElement | null>(null)
  // Found from the panel. A child's layout effect runs before the card ref is set.
  const cardRef = useRef<HTMLElement | null>(null)
  const attach = useCallback((element: HTMLDivElement | null) => {
    host.current = element
    cardRef.current = element?.closest<HTMLElement>("[data-card-surface]") ?? null
  }, [])
  const inner = useElementSize(host).w
  const room = useColumnRoom(cardRef)
  const measured = useChrome(cardRef, host)
  // The front's chrome holds the box still when a typed answer grows the reveal.
  const [front, setFront] = useState<{ chrome: number; width: number } | null>(null)
  if (!revealed && (front?.chrome !== measured || front.width !== inner)) setFront({ chrome: measured, width: inner })
  const chrome = revealed && front?.width === inner ? front.chrome : measured
  const url = cardAssetUrl(occlusion.imageAssetId)
  const image = useImageLoad(url)
  const [view, setView] = useState<View>(FIT_VIEW)

  const height = room ? boxHeight({ column: room.h, chrome, compact: false }) : PANEL_MAX_HEIGHT
  const { box, fitted } = stageLayout({ natural: image.natural, inner, height, compact: false })
  const label = useStageLabel(card, occlusion, revealed)

  return (
    <div ref={attach} className="w-full">
      <OcclusionStage
        masks={occlusion.masks}
        askedIds={occlusion.askedIds}
        mode={occlusion.mode}
        side={revealed ? "back" : "front"}
        showMasks={false}
        imageUrl={url}
        image={image}
        box={box}
        fitted={fitted}
        view={view}
        onViewChange={setView}
        label={label}
      />
    </div>
  )
}
