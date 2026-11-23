import { AppIcon } from "@/components/icon/AppIcon"
import { cn } from "@/lib/utils"

export function DeckMark({ icon, size, className }: { icon: string | null; size: number; className?: string }) {
  return (
    <span
      className={cn("grid shrink-0 place-items-center rounded-[10px] bg-canvas-sunken leading-none", className)}
      style={{ width: size, height: size }}
    >
      {icon ? (
        <span aria-hidden style={{ fontSize: Math.round(size / 2) }}>
          {icon}
        </span>
      ) : (
        <AppIcon name="square-stack" size={Math.round(size * 0.42)} className="text-ink-icon" />
      )}
    </span>
  )
}
