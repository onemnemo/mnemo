/**
 * The little diagrams the style controls are made of.
 *
 * None of these are icons, which is why none of them go through the icon registry: each one is a
 * sample of the thing it sets, drawn by the same rules the canvas draws it by. That is the only way a
 * picker can be trusted to show what you are about to get, and it is why they live in one file rather
 * than being redrawn inside each control that needs them. The flyout that arms a tool and the bar
 * that restyles a finished edge show the identical picture for the identical value.
 */

import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

import { shapePath } from "../canvas/shape-path"
import type {
  ArrowCap,
  CanvasBackground,
  EdgeRouting,
  LayoutAlgorithm,
  LineStyle,
  NodeShape,
  ShapeType,
} from "../model/document"
import type { BranchMaterial } from "./material"

export function LineGlyph({ line }: { line: LineStyle }) {
  if (line === "double") {
    return (
      <svg width={22} height={12} aria-hidden>
        <path d="M1 4.5 H21 M1 7.5 H21" stroke="currentColor" strokeWidth={1.3} fill="none" />
      </svg>
    )
  }
  return (
    <svg width={22} height={12} aria-hidden>
      <path
        d="M1 6 H21"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeDasharray={line === "dashed" ? "5 3" : line === "dotted" ? "0.5 3" : undefined}
        fill="none"
      />
    </svg>
  )
}

/**
 * A stroke at the weight it sets, on the same rule the line styles are drawn on.
 *
 * The real number rather than an exaggerated one. Three lines a pixel apart is a small difference to
 * look at, and it is exactly the difference the map will show.
 */
export function ThicknessGlyph({ thickness }: { thickness: number }) {
  return (
    <svg width={22} height={12} aria-hidden>
      <path d="M1 6 H21" stroke="currentColor" strokeWidth={thickness} strokeLinecap="round" fill="none" />
    </svg>
  )
}

export function RouteGlyph({ routing }: { routing: EdgeRouting }) {
  const d =
    routing === "curve"
      ? "M1 11 C8 11 8 1 21 1"
      : routing === "straight"
        ? "M1 11 L21 1"
        : "M1 11 H11 V1 H21"
  return (
    <svg width={22} height={12} aria-hidden>
      <path d={d} stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  )
}

/**
 * Both ends of an edge on one stub of line, for the slot that collapses the two of them.
 *
 * Drawn together rather than as two mirrored halves, because what someone is choosing here is a
 * direction: which way the edge points is the shape of the whole picture, not a property of each
 * end read separately.
 */
export function EndsGlyph({ start, end }: { start: ArrowCap; end: ArrowCap }) {
  return (
    <svg width={22} height={12} aria-hidden>
      <path d="M2 6 H20" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" fill="none" />
      {start === "arrow" ? <path d="M7 2.5 L1 6 L7 9.5 Z" fill="currentColor" /> : null}
      {start === "dot" ? <circle cx={3.4} cy={6} r={2.4} fill="currentColor" /> : null}
      {end === "arrow" ? <path d="M15 2.5 L21 6 L15 9.5 Z" fill="currentColor" /> : null}
      {end === "dot" ? <circle cx={18.6} cy={6} r={2.4} fill="currentColor" /> : null}
    </svg>
  )
}

/**
 * One rung of the loudness ladder.
 *
 * Card and outline are the same box with and without a fill, because that is the whole difference
 * between them on the canvas too. Plain is drawn as words over a rule rather than as an empty box,
 * since a plain node has no box at all and showing one would be the wrong promise.
 */
export function NodeShapeGlyph({ shape }: { shape: NodeShape }) {
  if (shape === "plain") {
    return (
      <svg width={22} height={12} aria-hidden>
        <path d="M5 5 H17" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" opacity={0.45} />
        <path d="M2 9.5 H20" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" />
      </svg>
    )
  }
  return (
    <svg width={22} height={12} aria-hidden>
      <rect
        x={1.5}
        y={2.5}
        width={19}
        height={7}
        rx={shape === "pill" ? 3.5 : 2}
        fill={shape === "outline" ? "none" : "currentColor"}
        fillOpacity={0.18}
        stroke="currentColor"
        strokeWidth={1.2}
      />
    </svg>
  )
}

const layoutDot = (x: number, y: number, r = 2.2) => <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="currentColor" stroke="none" />

const layoutPill = (x: number, y: number, w: number, h: number, root = false) => (
  <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} rx={Math.min(w, h) / 2} fill={root ? "currentColor" : "none"} />
)

const LAYOUT_BODY: Record<LayoutAlgorithm, ReactNode> = {
  balanced: (
    <>
      {layoutPill(13, 8.5, 8, 5, true)}
      <path d="M13 11C10.5 11 11 5 9 5M13 11C10.5 11 11 17 9 17M21 11C23.5 11 23 5 25 5M21 11C23.5 11 23 17 25 17" />
      {layoutPill(2, 3, 7, 4)}
      {layoutPill(2, 15, 7, 4)}
      {layoutPill(25, 3, 7, 4)}
      {layoutPill(25, 15, 7, 4)}
    </>
  ),
  treeRight: (
    <>
      {layoutPill(2, 8.5, 8, 5, true)}
      <path d="M10 11C15 11 15 4 20 4M10 11H20M10 11C15 11 15 18 20 18" />
      {layoutPill(20, 2, 9, 4)}
      {layoutPill(20, 9, 12, 4)}
      {layoutPill(20, 16, 7, 4)}
    </>
  ),
  treeDown: (
    <>
      {layoutPill(13, 2, 8, 5, true)}
      <path d="M17 7V10.5M17 10.5H6V15M17 10.5V15M17 10.5H28V15" />
      {layoutPill(2, 15, 8, 4.5)}
      {layoutPill(13, 15, 8, 4.5)}
      {layoutPill(24, 15, 8, 4.5)}
    </>
  ),
  radial: (
    <>
      {layoutPill(13, 8.5, 8, 5, true)}
      <path d="M17 8.5V5M21 11H26M17 13.5V17M13 11H8" />
      {layoutPill(14, 1.5, 6, 3.5)}
      {layoutPill(26, 9.25, 6, 3.5)}
      {layoutPill(14, 17, 6, 3.5)}
      {layoutPill(2, 9.25, 6, 3.5)}
    </>
  ),
  timeline: (
    <>
      <path d="M2 11H32" />
      {layoutDot(6, 11, 1.5)}
      {layoutDot(14, 11, 1.5)}
      {layoutDot(22, 11, 1.5)}
      {layoutDot(30, 11, 1.5)}
      <path d="M6 11V7M14 11V15M22 11V7M30 11V15" />
      {layoutPill(2.5, 3, 7, 4)}
      {layoutPill(10.5, 15, 7, 4)}
      {layoutPill(18.5, 3, 7, 4)}
      {layoutPill(26.5, 15, 7, 4)}
    </>
  ),
  free: (
    <>
      {layoutPill(13, 8.5, 8, 5, true)}
      {layoutPill(3, 2.5, 7, 4)}
      {layoutPill(24, 2, 8, 4)}
      {layoutPill(2, 15.5, 8, 4)}
      {layoutPill(25, 15, 7, 4)}
    </>
  ),
}

/** A shape of map: the root, its children and the branches between them, drawn 34 by 22 and scaled to `width`. */
export function LayoutGlyph({ algorithm, width = 34 }: { algorithm: LayoutAlgorithm; width?: number }) {
  return (
    <svg width={width} height={(width * 22) / 34} viewBox="0 0 34 22" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {LAYOUT_BODY[algorithm]}
    </svg>
  )
}

/** How a branch is drawn along its length: a stroke, a tapering ribbon, or a right-angle run. */
export function BranchGlyph({ material }: { material: BranchMaterial }) {
  return (
    <svg width={34} height={22} viewBox="0 0 34 22" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {material === "taper" ? (
        <path d="M4 15.5C14 15.5 18 4.4 30 4.6L30 5.4C18 5.6 15 18.5 4 18.5Z" fill="currentColor" stroke="none" />
      ) : (
        <path d={material === "step" ? "M4 17H15V5H30" : "M4 17C14 17 18 5 30 5"} />
      )}
    </svg>
  )
}

/** What the map sits on. */
export function BackgroundGlyph({ background }: { background: CanvasBackground }) {
  return (
    <svg width={34} height={22} viewBox="0 0 34 22" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {background === "plain" ? (
        <rect x={4} y={3.5} width={26} height={15} rx={3} strokeWidth={1.3} />
      ) : background === "grid" ? (
        <path d="M4 7H30M4 13H30M4 19H30M10 3V21M17 3V21M24 3V21" strokeWidth={1} opacity={0.8} />
      ) : (
        [0, 1, 2].map((row) =>
          [0, 1, 2, 3].map((col) => (
            <circle key={`${row}-${col}`} cx={6 + col * 7.3} cy={5 + row * 6} r={1.1} fill="currentColor" stroke="none" />
          )),
        )
      )}
    </svg>
  )
}

/** One branch hue, as the ring it will actually draw with. */
export function SwatchGlyph({ color, active }: { color: string; active: boolean }) {
  return (
    <span
      className={cn(
        "block size-4 rounded-full transition-transform duration-120",
        active && "scale-110 ring-2 ring-ink ring-offset-2 ring-offset-canvas",
      )}
      style={{ background: color }}
      aria-hidden
    />
  )
}

// Build at canvas scale so fixed corner radii survive glyph downscaling.
const SHAPE_BUILD_SCALE = 4
const SHAPE_PAD = 1

const ARROW_HEAD = 7
const ARROW_HEAD_SPREAD = 0.44

export function ShapeGlyph({
  shape,
  width,
  height,
  filled,
}: {
  shape: ShapeType
  width: number
  height: number
  filled?: boolean
}) {
  const w = (width - SHAPE_PAD * 2) * SHAPE_BUILD_SCALE
  const h = (height - SHAPE_PAD * 2) * SHAPE_BUILD_SCALE
  const inset = SHAPE_PAD * SHAPE_BUILD_SCALE

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width * SHAPE_BUILD_SCALE} ${height * SHAPE_BUILD_SCALE}`}
      data-shape={shape}
      aria-hidden
    >
      <g transform={`translate(${inset}, ${inset})`}>
        <path
          d={shapePath(shape, w, h)}
          fill={filled ? "currentColor" : "none"}
          fillOpacity={filled ? 0.2 : undefined}
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        {shape === "arrow" ? <path d={arrowHead(w, h)} fill="currentColor" /> : null}
      </g>
    </svg>
  )
}

function arrowHead(w: number, h: number): string {
  const length = Math.hypot(w, h)
  const ux = w / length
  const uy = -h / length
  const size = ARROW_HEAD * SHAPE_BUILD_SCALE
  const baseX = w - ux * size
  const baseY = 0 - uy * size
  const px = -uy * size * ARROW_HEAD_SPREAD
  const py = ux * size * ARROW_HEAD_SPREAD
  return `M${w},0 L${baseX + px},${baseY + py} L${baseX - px},${baseY - py} Z`
}
