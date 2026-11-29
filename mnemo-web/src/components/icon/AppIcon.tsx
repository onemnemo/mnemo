import { getIconMarkup, getLucideIcon, isAliased, isMark, type IconName } from "@/components/icon/icon-registry"
import { cn } from "@/lib/utils"

const DEFAULT_STROKE = 1.75

export interface AppIconProps {
  name: IconName
  /** Square size in px. */
  size?: number
  width?: number
  height?: number
  className?: string
  strokeWidth?: number
  preserveColors?: boolean
  title?: string
}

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

  // Project art first so a custom file can claim a bare name.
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
