import { cn } from "@/lib/utils"

// Drawn beside a visually hidden native radio that handles the arrow keys. It matches the checkbox with an
// ink ring when off and a solid fill when on.
export function RadioMark({ checked, className }: { checked: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-4 shrink-0 place-items-center rounded-full transition-[background-color,box-shadow] duration-[var(--duration-fast)]",
        checked ? "bg-solid" : "shadow-[inset_0_0_0_1.5px_var(--ink-3)]",
        className,
      )}
    >
      {checked ? <span className="size-1.5 rounded-full bg-solid-fg" /> : null}
    </span>
  )
}
