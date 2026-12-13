import type { Ref } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { cn } from "@/lib/utils"

import type { Box } from "./geometry"

export function DragChip({
  chipRef,
  icon,
  label,
  small,
  iconClassName,
}: {
  chipRef: Ref<HTMLDivElement>
  icon: string
  label: string
  small: boolean
  iconClassName?: string
}) {
  return (
    <div
      ref={chipRef}
      className={cn(
        "absolute left-0 top-0 flex items-center rounded-md bg-surface-float shadow-pop",
        small ? "size-6 justify-center" : "h-7 max-w-[240px] gap-2 px-2.5",
      )}
    >
      <AppIcon name={icon} size={small ? 14 : 16} className={cn("text-ink-3", iconClassName)} />
      {small ? null : <span className="min-w-0 truncate text-[13.5px] font-medium text-ink">{label}</span>}
    </div>
  )
}

export function FolderHighlight({ box }: { box: Box }) {
  return (
    <div
      className="absolute rounded-md bg-[color-mix(in_oklab,var(--accent)_14%,transparent)] shadow-[inset_0_0_0_1.5px_var(--accent)]"
      style={box}
    />
  )
}
