import { AppIcon } from "@/components/icon/AppIcon"
import { cn } from "@/lib/utils"

export function BrandLogo({ width, height, className }: { width: number; height: number; className?: string }) {
  return (
    <AppIcon
      name="branding/mnemo-mark"
      width={width}
      height={height}
      aria-hidden
      className={cn("block shrink-0 text-ink", className)}
    />
  )
}
