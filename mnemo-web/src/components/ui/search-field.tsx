import { AppIcon } from "@/components/icon/AppIcon"
import { cn } from "@/lib/utils"

/** The search pill. Callers set its width and height through `className`. */
export function SearchField({
  value,
  onChange,
  placeholder,
  onEnter,
  clearOnEscape,
  autoFocus,
  spellCheck,
  className,
}: {
  value: string
  onChange: (next: string) => void
  /** Also the accessible name. */
  placeholder: string
  onEnter?: () => void
  /** Escape clears a filled field, and blurs it once it is empty. */
  clearOnEscape?: boolean
  autoFocus?: boolean
  spellCheck?: boolean
  className?: string
}) {
  return (
    <label
      className={cn(
        "flex h-8 items-center gap-2 rounded-lg bg-frame-hover px-2.5 text-ink-3 focus-within:shadow-[inset_0_0_0_1.5px_var(--accent)]",
        className,
      )}
    >
      <AppIcon name="search" size={15} strokeWidth={1.7} className="shrink-0" />
      <input
        autoFocus={autoFocus}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === "Enter") onEnter?.()
          else if (event.key === "Escape" && clearOnEscape) {
            if (value) {
              event.stopPropagation()
              onChange("")
            } else event.currentTarget.blur()
          }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        spellCheck={spellCheck}
        className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3"
      />
    </label>
  )
}
