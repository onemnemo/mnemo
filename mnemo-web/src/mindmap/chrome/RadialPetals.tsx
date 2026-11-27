import type { CSSProperties } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { branchColor } from "../scene/tokens"
import { LayoutGlyph, NodeShapeGlyph, ShapeGlyph } from "./glyphs"
import {
  CHIP_RADIUS,
  PETAL_HEIGHT,
  PETAL_RADIUS,
  PETAL_ROUND,
  PETAL_WIDTH,
  polar,
  sectorAngle,
  SUB_RADIUS,
  subAngle,
  type RingHit,
} from "./radial"
import type { RingGlyph, RingSector } from "./sectors"

/** Half the box the ring is drawn in: the chips' outer edge plus room for their shadow. */
export const RING_BOX = SUB_RADIUS + CHIP_RADIUS + 10

const INK = "color var(--duration-petal) ease"
const PAINT = "background-color var(--duration-petal) ease, box-shadow var(--duration-petal) ease"

/** A sub item's entrance: a quick fade and a settle outward, each item a beat after the last. `from` is where the ring's centre sits relative to the item's own centre. */
function subring(shown: boolean, item: number, from?: { x: number; y: number }): CSSProperties {
  const delay = shown ? `calc(var(--stagger-subring) * ${item})` : "0ms"
  return {
    opacity: shown ? 1 : 0,
    transform: shown ? "scale(1)" : "scale(0.9)",
    transformOrigin: from ? `${CHIP_RADIUS + from.x}px ${CHIP_RADIUS + from.y}px` : undefined,
    transition: `opacity var(--duration-subring-fade) ease ${delay}, transform var(--duration-subring) var(--ease-settle) ${delay}`,
  }
}

interface PetalsProps {
  sectors: readonly RingSector[]
  inert: ReadonlySet<string>
  hit: RingHit
}

/**
 * The ring itself: a faint guide circle, one petal per sector on it, and each sector's chips on an
 * outer arc. Every sub-ring stays mounted and only the hot one is shown, so opening one is a transition.
 */
export function RadialPetals({ sectors, inert, hit }: PetalsProps) {
  const count = sectors.length
  const box = RING_BOX * 2

  return (
    <div className="absolute" style={{ left: -RING_BOX, top: -RING_BOX, width: box, height: box }}>
      <svg className="absolute inset-0 overflow-visible" viewBox={`${-RING_BOX} ${-RING_BOX} ${box} ${box}`} aria-hidden>
        <circle r={PETAL_RADIUS} fill="none" strokeWidth={1} strokeDasharray="2 5" style={{ stroke: "var(--line-soft)" }} />
      </svg>

      <div className="absolute inset-0" style={{ filter: "var(--ring-shadow)" }}>
        {sectors.map((sector, index) => (
          <Petal
            key={sector.id}
            sector={sector}
            angle={sectorAngle(index, count)}
            state={faceState(sector, inert, hit, index)}
          />
        ))}

        {sectors.flatMap((sector, index) =>
          (sector.sub ?? []).map((item, j, all) => {
            const at = polar(subAngle(index, count, j, all.length), SUB_RADIUS)
            const on = hit.hot === index && hit.sub === j && !inert.has(item.id)
            const enter = subring(hit.hot === index && !inert.has(sector.id), j, { x: -at.x, y: -at.y })
            return (
              <div
                key={`chip-${sector.id}-${item.id}`}
                className={cn(
                  "absolute grid -translate-1/2 place-items-center rounded-full",
                  on ? "text-solid-fg" : inert.has(item.id) ? "text-ink-3" : "text-ink-2",
                )}
                style={{
                  left: RING_BOX + at.x,
                  top: RING_BOX + at.y,
                  width: CHIP_RADIUS * 2,
                  height: CHIP_RADIUS * 2,
                  background: on ? "var(--solid)" : "var(--surface-float)",
                  boxShadow: `inset 0 0 0 1px ${on ? "var(--solid)" : "var(--line)"}`,
                  ...enter,
                  transition: `${PAINT}, ${enter.transition}`,
                }}
              >
                <span className={cn("flex", inert.has(item.id) && "opacity-50")}>
                  <GlyphView glyph={item.glyph} hot={on} />
                </span>
              </div>
            )
          }),
        )}
      </div>
    </div>
  )
}

type FaceState = "rest" | "hot" | "parent" | "inert"

function faceState(sector: RingSector, inert: ReadonlySet<string>, hit: RingHit, index: number): FaceState {
  if (inert.has(sector.id)) {
    return "inert"
  }
  if (hit.hot !== index) {
    return "rest"
  }
  return hit.sub === null ? "hot" : "parent"
}

function Petal({ sector, angle, state }: { sector: RingSector; angle: number; state: FaceState }) {
  const t = useT()
  const at = polar(angle, PETAL_RADIUS)
  const lit = state === "hot" || state === "parent"

  return (
    <div
      className={cn(
        "absolute flex -translate-1/2 items-center justify-center",
        lit ? "text-accent-ink" : state === "inert" ? "text-ink-3" : "text-ink-2",
      )}
      style={{
        left: RING_BOX + at.x,
        top: RING_BOX + at.y,
        width: PETAL_WIDTH,
        height: PETAL_HEIGHT,
        borderRadius: PETAL_ROUND,
        background: lit ? "var(--accent-wash)" : "var(--surface-float)",
        boxShadow: `inset 0 0 0 ${lit ? 1.5 : 1}px ${lit ? "var(--accent)" : "var(--line)"}`,
        transition: `${PAINT}, ${INK}`,
      }}
    >
      <span className={cn("flex flex-col items-center gap-[5px]", state === "inert" && "opacity-50")}>
        <GlyphView glyph={sector.glyph} hot={lit} />
        <span className={cn("text-[11px] leading-none whitespace-nowrap", lit ? "font-semibold" : "font-medium")}>
          {t("Mindmap", sector.labelKey)}
        </span>
      </span>
    </div>
  )
}

/** One sector's or sub item's picture, in the colour its petal or chip sets. */
function GlyphView({ glyph, hot }: { glyph: RingGlyph; hot: boolean }) {
  switch (glyph.kind) {
    case "icon":
      return <AppIcon name={glyph.name} size={19} strokeWidth={1.7} />
    case "shape":
      return <ShapeGlyph shape={glyph.shape} width={19} height={19} filled={hot} />
    case "node":
      return <NodeShapeGlyph shape={glyph.shape} />
    case "layout":
      return <LayoutGlyph algorithm={glyph.algorithm} width={22} />
    case "swatch":
      return (
        <span
          className="block size-4 rounded-full"
          style={{
            background: branchColor(glyph.index),
            boxShadow: hot
              ? "0 0 0 2px var(--solid), 0 0 0 3.5px var(--solid-fg)"
              : "0 0 0 1px color-mix(in srgb, var(--ink) 8%, transparent)",
          }}
        />
      )
  }
}
