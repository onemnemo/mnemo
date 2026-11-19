import type { ReactNode } from "react"

import { RouteLink } from "@/app/RouteLink"
import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS, PRESS } from "@/components/ui/interaction"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { sparkRuns } from "./spark"
import type { WidgetManifest } from "./widgets/manifest"

/** The widget's own display name. Every widget draws its own heading, so every widget needs this. */
export function useWidgetTitle(manifest: WidgetManifest): string {
  return useT()(manifest.ns, manifest.displayNameKey ?? "Title")
}

/**
 * The pieces every widget is built from.
 *
 * The tile frame deliberately owns none of this. A fixed title row forced every
 * widget to wear a header whether or not it had anything to put in one, and gave
 * none of them anywhere to put a control. These are shared parts instead: the
 * consistency comes from widgets composing the same pieces, not from a frame
 * imposing them.
 */

/**
 * Every widget's outer padding. Kept in one place because a board where one tile
 * is padded 14px and its neighbour 16px reads as sloppy long before anyone can
 * say why.
 *
 * The activity heatmap sizes its squares from this padding (28px of height) and from the head
 * (18px plus its 8px margin). Change either and its budget has to follow.
 */
export function Body({
  children,
  className,
  href,
  title,
}: {
  children: ReactNode
  className?: string
  /** Makes the whole body one destination. Widgets that are a single place to go use this. */
  href?: string
  title?: string
}) {
  const shared = cn("flex h-full w-full flex-col px-4 py-3.5 text-left", href && "transition-colors hover:bg-frame-hover", className)

  if (href) {
    return (
      <RouteLink to={href} title={title} className={shared} style={{ transitionDuration: "var(--duration-fast)" }}>
        {children}
      </RouteLink>
    )
  }
  return (
    <div title={title} className={shared}>
      {children}
    </div>
  )
}

/**
 * The widget's own title.
 *
 * Small and grey on purpose. Set in bold ink, four widgets shout their own names
 * and the data, the only reason any of them exist, comes second. A label should
 * be findable, not loud.
 */
export function Head({
  title,
  icon,
  right,
  className,
}: {
  title: string
  icon?: string
  right?: ReactNode
  className?: string
}) {
  return (
    <div className={cn("mb-2 flex h-[18px] shrink-0 items-center gap-2 text-[13px] font-medium text-ink-3", className)}>
      {icon && <AppIcon name={icon} size={15} strokeWidth={1.7} className="shrink-0" />}
      <span className="min-w-0 truncate">{title}</span>
      {right && <span className="ml-auto flex min-w-0 shrink-0 items-center whitespace-nowrap tabular-nums">{right}</span>}
    </div>
  )
}

/** A number that is meant to be read across the room. */
export function Stat({
  value,
  unit,
  scale = 1,
  className,
}: {
  value: ReactNode
  unit?: string
  /** 1 is the standard 28px. Smaller for cramped tiles, larger for a hero. */
  scale?: number
  className?: string
}) {
  return (
    <p className={cn("flex items-baseline gap-2", className)}>
      <span
        className="font-bold leading-[1.1] tracking-[-0.02em] tabular-nums text-ink"
        style={{ fontSize: Math.round(28 * scale) }}
      >
        {value}
      </span>
      {unit && <span className="truncate text-[14px] font-medium text-ink-3">{unit}</span>}
    </p>
  )
}

/** The quiet line under a number: what it measures. Sits at the foot of the tile. */
export function Foot({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("mt-auto truncate text-[12.5px] text-ink-3", className)}>{children}</p>
}

/** The line a widget shows when it genuinely has nothing to report. `ok` marks it as good news. */
export function Empty({ children, ok }: { children: ReactNode; ok?: boolean }) {
  return (
    <div className="flex flex-1 flex-col items-start justify-end gap-2.5">
      <p className={cn("flex items-center gap-2 text-[13.5px]", ok ? "font-medium text-ink-2" : "text-ink-3")}>
        {ok && <AppIcon name="circle-check" size={16} strokeWidth={1.8} className="shrink-0 text-tone-green" />}
        {children}
      </p>
    </div>
  )
}

/** The mix of work waiting, as one bar. */
export function MixBar({
  counts,
  className,
}: {
  counts: { new: number; learning: number; due: number }
  className?: string
}) {
  const total = counts.new + counts.learning + counts.due
  const segments = [
    { value: counts.new, className: "bg-state-new" },
    { value: counts.learning, className: "bg-state-learn" },
    { value: counts.due, className: "bg-state-due" },
  ]

  return (
    <span className={cn("flex h-[5px] gap-0.5 rounded-[3px]", total === 0 && "bg-frame-active", className)}>
      {segments.map((segment, index) =>
        segment.value > 0 ? (
          <span key={index} className={cn("min-w-0 rounded-[3px]", segment.className)} style={{ flex: segment.value }} />
        ) : null,
      )}
    </span>
  )
}

export function Legend({
  items,
  className,
  children,
}: {
  items: Array<{ label: string; dot: string }>
  className?: string
  /** A trailing note in the quieter tone, such as how long the work will take. */
  children?: ReactNode
}) {
  return (
    <p className={cn("flex flex-wrap items-center gap-x-[18px] gap-y-1 text-[13px] text-ink-2", className)}>
      {items.map((item) => (
        <span key={item.label} className="flex items-center gap-1.5">
          <span className={cn("size-1.5 shrink-0 rounded-full", item.dot)} />
          {item.label}
        </span>
      ))}
      {children && <span className="text-ink-3">{children}</span>}
    </p>
  )
}

/** A flat progress track: 6px, soft corners, filled in ink. */
export function Meter({ percent, className }: { percent: number; className?: string }) {
  return (
    <span
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      className={cn("block h-1.5 rounded-[3px] bg-frame-active", className)}
    >
      <span
        className="block h-full rounded-[3px] bg-ink transition-[width]"
        style={{ width: `${Math.min(100, Math.max(0, percent))}%`, transitionDuration: "var(--duration-slow)" }}
      />
    </span>
  )
}

/**
 * A trend line with no axes, no grid and no labels. A sparkline earns its space
 * by showing direction in a glance; the moment it needs a legend it should have
 * been a chart.
 */
export function Spark({ values, className }: { values: readonly (number | null)[]; className?: string }) {
  const runs = sparkRuns(values)
  if (!runs.length) return null

  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={cn("h-full w-full", className)} aria-hidden>
      {runs.map((points) => (
        <polyline
          key={points}
          points={points}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  )
}

export interface Bar {
  key: string
  label?: string
  parts: Array<{ value: number; className: string }>
}

/** The gap between columns shrinks as there are more of them. */
function barGap(count: number): number {
  return count > 14 ? 3 : count > 7 ? 6 : 10
}

/**
 * Stacked columns on a shared baseline.
 *
 * Flex rather than an SVG, so they stay crisp at any width and reflow when the
 * tile is resized: a chart has to survive going from a 2x1 to a 4x1 without
 * being re-authored.
 */
export function Bars({
  bars,
  labelEvery = 1,
  className,
}: {
  bars: Bar[]
  /** Label every nth column. Thirty days of labels is noise; seven is a week. */
  labelEvery?: number
  className?: string
}) {
  const totals = bars.map((bar) => bar.parts.reduce((sum, part) => sum + part.value, 0))
  const max = Math.max(1, ...totals)

  return (
    <div className={cn("flex min-h-0 flex-1 items-stretch justify-between", className)} style={{ gap: barGap(bars.length) }}>
      {bars.map((bar, index) => (
        <div key={bar.key} className="flex min-w-0 max-w-16 flex-1 flex-col justify-end gap-1.5">
          <div
            title={`${bar.label ?? ""}: ${totals[index]}`}
            className="flex w-full flex-col justify-end overflow-hidden rounded-[4px]"
            style={{ height: `${(totals[index] / max) * 100}%`, minHeight: totals[index] > 0 ? 3 : 0 }}
          >
            {bar.parts.map((part, partIndex) =>
              part.value > 0 ? (
                <span
                  key={partIndex}
                  className={part.className}
                  style={{ height: `${(part.value / (totals[index] || 1)) * 100}%` }}
                />
              ) : null,
            )}
          </div>
          <span className="h-3.5 truncate text-center text-[11px] leading-[14px] text-ink-3">
            {index % labelEvery === 0 ? bar.label : ""}
          </span>
        </div>
      ))}
    </div>
  )
}

/**
 * One line of a list widget. The meta column is fixed to the right and never
 * wraps, so five rows read as a table rather than five ragged sentences.
 */
export function ItemRow({
  glyph,
  title,
  meta,
  href,
}: {
  glyph?: ReactNode
  title: string
  meta?: string
  href?: string
}) {
  const className = cn(
    "-mx-1 flex min-h-[27px] w-[calc(100%+8px)] shrink-0 items-center gap-2 rounded-md pl-1.5 pr-1 text-left text-[13.5px] transition-colors hover:bg-frame-hover",
    FOCUS,
  )
  const content = (
    <>
      {glyph && <span className="grid size-4 shrink-0 place-items-center text-[14px] leading-none text-ink-3">{glyph}</span>}
      <span className="min-w-0 flex-1 truncate font-medium text-ink">{title}</span>
      {meta && <span className="ml-1 shrink-0 text-[12.5px] tabular-nums text-ink-3">{meta}</span>}
    </>
  )

  if (href) {
    return (
      <RouteLink to={href} title={title} className={className} style={{ transitionDuration: "var(--duration-fast)" }}>
        {content}
      </RouteLink>
    )
  }
  return <div className={className}>{content}</div>
}

/**
 * A page or deck as its own card: a mark, a title that wraps to two lines, and when it was
 * touched. Cards sit side by side on the board with nothing behind them.
 */
export function ItemCard({
  glyph,
  title,
  meta,
  href,
}: {
  glyph: ReactNode
  title: string
  meta?: string
  href: string
}) {
  return (
    <RouteLink
      to={href}
      title={title}
      className={cn(
        "flex min-w-0 flex-col gap-2.5 rounded-xl bg-frame px-4 py-3.5 text-left transition-colors hover:bg-frame-hover",
        PRESS,
        FOCUS,
      )}
      style={{ transitionDuration: "var(--duration-fast)" }}
    >
      <span className="grid size-5 shrink-0 place-items-center text-[18px] leading-none text-ink-2">{glyph}</span>
      <span className="line-clamp-2 flex-1 text-[14px] font-[550] leading-[1.35] text-ink">{title}</span>
      {meta && <span className="truncate text-[12.5px] text-ink-3">{meta}</span>}
    </RouteLink>
  )
}

/** The row of {@link ItemCard}s. The widget draws its own heading above it, with no panel behind. */
export function CardRow({ columns, children }: { columns: number; children: ReactNode }) {
  return (
    <div className="grid min-h-0 flex-1 gap-3.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {children}
    </div>
  )
}
