import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

export function StyleTile({
  label,
  active,
  onClick,
  children,
}: {
  label: string
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "flex flex-col items-center gap-[5px] rounded-lg pb-[7px] pt-2 transition-colors",
        active ? "bg-frame-active text-ink" : "text-ink-2 hover:bg-frame-hover hover:text-ink",
      )}
    >
      {children}
      <span className={cn("max-w-full truncate px-1 text-[11.5px]", active && "font-medium")}>{label}</span>
    </button>
  )
}
