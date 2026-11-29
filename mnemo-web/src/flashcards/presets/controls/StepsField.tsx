import { cn } from "@/lib/utils"

// Reports every keystroke so the invalid ring shows while typing.
export function StepsField({
  value,
  invalid,
  onChange,
  label,
}: {
  value: string
  invalid: boolean
  onChange: (next: string) => void
  // Accessible name. The visible label lives in the row shell.
  label: string
}) {
  return (
    <input
      value={value}
      aria-label={label}
      aria-invalid={invalid}
      spellCheck={false}
      autoComplete="off"
      onChange={(event) => onChange(event.target.value)}
      className={cn(
        "h-8 w-[140px] rounded-lg bg-transparent px-2.5 text-center text-[13px] tabular-nums text-ink outline-none",
        // Keep the invalid ring on focus. Otherwise the error hides when refocused.
        invalid
          ? "shadow-[0_0_0_1.5px_var(--danger)]"
          : "shadow-[0_0_0_1px_var(--line)] focus:shadow-[0_0_0_1.5px_var(--solid)]",
      )}
    />
  )
}
