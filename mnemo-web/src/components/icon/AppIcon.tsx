import { getIconMarkup, getLucideIcon, isAliased, isMark, type IconName } from "@/components/icon/icon-registry"
import { cn } from "@/lib/utils"

/** Line weight for every glyph, lucide or drawn, so the set reads as one. Page marks keep their own. */
const DEFAULT_STROKE = 1.75

export interface AppIconProps {
  /** An icon name ("house", "trash-2"), or a project icon ("sidebar/overview"). */
  name: IconName
  /** Square size in px. Overridden by width/height. */
  size?: number
  width?: number
  height?: number
  className?: string
  /** Line weight. Defaults to 1.75, or the art's own 1.3 for a page mark; colour art keeps its own. */
  strokeWidth?: number
  /** Keep the source SVG's own colors (the multi-color badges) instead of tinting. */
  preserveColors?: boolean
  /** Accessible label; when omitted the icon is aria-hidden (decorative). */
  title?: string
}

/**
 * The only way icons enter the UI.
 *
 * Both sources render to the same box and inherit `color`, so a caller never has to know
 * whether a name resolved to a lucide glyph or to hand-drawn art, and swapping one for
 * the other is a change to the registry alone.
 */
export function AppIcon({
  name,
  size = 16,
  width,
  height,
  className,
  strokeWidth,
  preserveColors,
  title,
}: AppIconProps) {
  const shared = {
    role: title ? ("img" as const) : undefined,
    "aria-label": title,
    "aria-hidden": title ? undefined : true,
  }

  // Project art first, so a bare name can be claimed by a custom file.
  const markup = isAliased(name) ? null : getIconMarkup(name, preserveColors, strokeWidth ?? (isMark(name) ? undefined : DEFAULT_STROKE))
  if (markup != null) {
    return (
      <span
        {...shared}
        className={cn("inline-flex shrink-0 [&>svg]:block [&>svg]:size-full", className)}
        style={{ width: width ?? size, height: height ?? size }}
        dangerouslySetInnerHTML={{ __html: markup }}
      />
    )
  }

  const Lucide = getLucideIcon(name)
  if (Lucide != null) {
    return (
      <Lucide
        {...shared}
        className={cn("inline-block shrink-0", className)}
        width={width ?? size}
        height={height ?? size}
        strokeWidth={strokeWidth ?? DEFAULT_STROKE}
      />
    )
  }

  if (import.meta.env.DEV) console.error(`[AppIcon] unknown icon "${name}"`)
  return null
}
