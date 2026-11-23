import { cn } from "@/lib/utils"

/** The full width bar that shows the answer. It is quiet so the card leads. */
export function RevealBar({
  label,
  keyLabel,
  onClick,
  className,
}: {
  label: string
  keyLabel: string
  onClick: () => void
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-canvas-sunken text-[14px] font-medium text-ink shadow-[0_0_0_1px_var(--line)] transition-colors hover:bg-frame-hover",
        className,
      )}
    >
      {label}
      <span className="rounded-[5px] bg-ink/10 px-1.5 py-0.5 text-[11px] font-medium">{keyLabel}</span>
    </button>
  )
}
