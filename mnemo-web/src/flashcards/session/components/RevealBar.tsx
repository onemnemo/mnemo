import { cn } from "@/lib/utils"

const TONES = {
  quiet: { bar: "gap-1.5 bg-canvas-sunken text-ink shadow-[0_0_0_1px_var(--line)] hover:bg-frame-hover", key: "bg-ink/10" },
  solid: { bar: "gap-2.5 bg-solid text-solid-fg hover:bg-solid-hover", key: "bg-solid-fg/15" },
} as const

/** The full width bar with its key chip. Quiet so the card leads, or solid for the step that leaves the screen. */
export function RevealBar({
  label,
  keyLabel,
  onClick,
  tone = "quiet",
  className,
}: {
  label: string
  keyLabel: string
  onClick: () => void
  tone?: keyof typeof TONES
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex h-11 w-full cursor-pointer items-center justify-center rounded-lg text-[14px] font-medium transition-colors",
        TONES[tone].bar,
        className,
      )}
    >
      <span className="min-w-0 truncate">{label}</span>
      <span aria-hidden={tone === "solid" || undefined} className={cn("shrink-0 rounded-[5px] px-1.5 py-0.5 text-[11px] font-medium", TONES[tone].key)}>
        {keyLabel}
      </span>
    </button>
  )
}
