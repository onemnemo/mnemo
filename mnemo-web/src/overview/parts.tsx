import type { ReactNode } from "react"

import { RouteLink } from "@/app/RouteLink"
import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS, PRESS } from "@/components/ui/interaction"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { widgetName, type WidgetManifest } from "./widgets/manifest"

export function useWidgetTitle(manifest: WidgetManifest): string {
  return widgetName(useT(), manifest)
}

// The activity heatmap sizes its squares from this padding and Head. Change them together.
export function Body({
  children,
  className,
  href,
  title,
}: {
  children: ReactNode
  className?: string
  href?: string
  title?: string
}) {
  const shared = cn("flex h-full w-full flex-col px-4 py-3.5 text-left", href && "transition-colors duration-[var(--duration-fast)] hover:bg-frame-hover", className)

  if (href) {
    return (
      <RouteLink to={href} title={title} className={shared}>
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

export function Stat({
  value,
  unit,
  scale = 1,
  faint,
  className,
}: {
  value: ReactNode
  unit?: string
  scale?: number
  faint?: boolean
  className?: string
}) {
  return (
    <p className={cn("flex items-baseline gap-2", className)}>
      <span
        className={cn("font-bold leading-[1.1] tracking-[-0.02em] tabular-nums", faint ? "text-ink-4" : "text-ink")}
        style={{ fontSize: Math.round(28 * scale) }}
      >
        {value}
      </span>
      {unit && <span className="truncate text-[14px] font-medium text-ink-3">{unit}</span>}
    </p>
  )
}

export function Dash({ className }: { className?: string }) {
  return <span aria-hidden className={cn("inline-block h-[3px] w-4 rounded-full bg-current align-middle", className)} />
}

export function Foot({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("mt-auto truncate text-[12.5px] text-ink-3", className)}>{children}</p>
}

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
        className="block h-full rounded-[3px] bg-ink transition-[width] duration-[var(--duration-slow)]"
        style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
      />
    </span>
  )
}

export function ItemRow({
  glyph,
  title,
  context,
  meta,
  href,
}: {
  glyph?: ReactNode
  title: string
  /** Where the item is, after the title. */
  context?: string
  meta?: string
  href?: string
}) {
  const className = cn(
    "-mx-1 flex min-h-[27px] w-[calc(100%+8px)] shrink-0 items-center gap-2 rounded-md pl-1.5 pr-1 text-left text-[13.5px] transition-colors duration-[var(--duration-fast)] hover:bg-frame-hover",
    FOCUS,
  )
  const content = (
    <>
      {glyph && <span className="grid size-4 shrink-0 place-items-center text-[14px] leading-none text-ink-3">{glyph}</span>}
      <span className="min-w-0 flex-1 truncate font-medium text-ink">
        {title}
        {context && <span className="ml-2 text-[12.5px] font-normal text-ink-3">{context}</span>}
      </span>
      {meta && <span className="ml-1 shrink-0 text-[12.5px] tabular-nums text-ink-3">{meta}</span>}
    </>
  )

  if (href) {
    return (
      <RouteLink to={href} title={title} className={className}>
        {content}
      </RouteLink>
    )
  }
  return <div className={className}>{content}</div>
}

export function ItemCard({
  glyph,
  title,
  context,
  meta,
  href,
}: {
  glyph: ReactNode
  title: string
  context?: string
  meta?: string
  href: string
}) {
  return (
    <RouteLink
      to={href}
      title={title}
      className={cn(
        "flex min-w-0 flex-col gap-2.5 rounded-lg bg-frame px-4 py-3.5 text-left transition-colors hover:bg-frame-hover",
        PRESS,
        FOCUS,
        "duration-[var(--duration-fast)]",
      )}
    >
      <span className="grid size-5 shrink-0 place-items-center text-[18px] leading-none text-ink-2">{glyph}</span>
      {/* A clamped box that grows shows part of the lines it cut. The space goes around it instead. */}
      <span className="flex-1">
        <span className="line-clamp-2 text-[14px] font-[550] leading-[1.35] text-ink">{title}</span>
      </span>
      {(context || meta) && (
        <span className="flex min-w-0 flex-wrap justify-between gap-x-2 text-[12.5px] text-ink-3">
          {context && <span className="max-w-full truncate">{context}</span>}
          {meta && <span>{meta}</span>}
        </span>
      )}
    </RouteLink>
  )
}

export function CardRow({ columns, children }: { columns: number; children: ReactNode }) {
  return (
    <div className="grid min-h-0 flex-1 gap-3.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {children}
    </div>
  )
}
