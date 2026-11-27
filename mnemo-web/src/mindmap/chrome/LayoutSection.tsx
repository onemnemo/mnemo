import type { ReactNode } from "react"

import { useT } from "@/i18n/useT"

import { LAYOUT_ALGORITHMS, type LayoutAlgorithm } from "../model/document"
import { LAYOUT_KEY } from "./choices"
import { StyleTile } from "./StyleTile"
import { TidyButton, type TidyButtonProps } from "./TidyButton"

export interface LayoutSectionProps extends TidyButtonProps {
  algorithm: LayoutAlgorithm | null
  onAlgorithm: (algorithm: LayoutAlgorithm) => void
}

/** The Layout section of the map style menu: its name with Tidy up beside it, then the arrangements. */
export function LayoutSection(props: LayoutSectionProps) {
  const t = useT()

  return (
    <div>
      <div className="flex items-center py-1 pl-2 pr-0.5">
        <h3 className="text-[11.5px] font-medium tracking-[0.01em] text-ink-3">
          {t("Mindmap", "Layout")}
        </h3>
        <span className="flex-1" />
        <TidyButton {...props} />
      </div>
      <div className="grid grid-cols-3 gap-1">
        {LAYOUT_ALGORITHMS.map((value) => (
          <StyleTile
            key={value}
            label={t("Mindmap", LAYOUT_KEY[value])}
            active={props.algorithm === value}
            onClick={() => props.onAlgorithm(value)}
          >
            <ArrangementGlyph algorithm={value} />
          </StyleTile>
        ))}
      </div>
    </div>
  )
}

const dot = (x: number, y: number, r = 2.2) => <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="currentColor" stroke="none" />

const pill = (x: number, y: number, w: number, h: number, root = false) => (
  <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} rx={Math.min(w, h) / 2} fill={root ? "currentColor" : "none"} />
)

const GLYPH_BODY: Record<LayoutAlgorithm, ReactNode> = {
  balanced: (
    <>
      {pill(13, 8.5, 8, 5, true)}
      <path d="M13 11C10.5 11 11 5 9 5M13 11C10.5 11 11 17 9 17M21 11C23.5 11 23 5 25 5M21 11C23.5 11 23 17 25 17" />
      {pill(2, 3, 7, 4)}
      {pill(2, 15, 7, 4)}
      {pill(25, 3, 7, 4)}
      {pill(25, 15, 7, 4)}
    </>
  ),
  treeRight: (
    <>
      {pill(2, 8.5, 8, 5, true)}
      <path d="M10 11C15 11 15 4 20 4M10 11H20M10 11C15 11 15 18 20 18" />
      {pill(20, 2, 9, 4)}
      {pill(20, 9, 12, 4)}
      {pill(20, 16, 7, 4)}
    </>
  ),
  treeDown: (
    <>
      {pill(13, 2, 8, 5, true)}
      <path d="M17 7V10.5M17 10.5H6V15M17 10.5V15M17 10.5H28V15" />
      {pill(2, 15, 8, 4.5)}
      {pill(13, 15, 8, 4.5)}
      {pill(24, 15, 8, 4.5)}
    </>
  ),
  radial: (
    <>
      {pill(13, 8.5, 8, 5, true)}
      <path d="M17 8.5V5M21 11H26M17 13.5V17M13 11H8" />
      {pill(14, 1.5, 6, 3.5)}
      {pill(26, 9.25, 6, 3.5)}
      {pill(14, 17, 6, 3.5)}
      {pill(2, 9.25, 6, 3.5)}
    </>
  ),
  timeline: (
    <>
      <path d="M2 11H32" />
      {dot(6, 11, 1.5)}
      {dot(14, 11, 1.5)}
      {dot(22, 11, 1.5)}
      {dot(30, 11, 1.5)}
      <path d="M6 11V7M14 11V15M22 11V7M30 11V15" />
      {pill(2.5, 3, 7, 4)}
      {pill(10.5, 15, 7, 4)}
      {pill(18.5, 3, 7, 4)}
      {pill(26.5, 15, 7, 4)}
    </>
  ),
  free: (
    <>
      {pill(13, 8.5, 8, 5, true)}
      {pill(3, 2.5, 7, 4)}
      {pill(24, 2, 8, 4)}
      {pill(2, 15.5, 8, 4)}
      {pill(25, 15, 7, 4)}
    </>
  ),
}

/** An arrangement as a 34 by 22 drawing in the current colour. */
function ArrangementGlyph({ algorithm }: { algorithm: LayoutAlgorithm }) {
  return (
    <svg width={34} height={22} viewBox="0 0 34 22" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {GLYPH_BODY[algorithm]}
    </svg>
  )
}
