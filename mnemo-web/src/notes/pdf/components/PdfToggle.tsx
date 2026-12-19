import { Checkbox } from "@/components/ui/checkbox"

// The whole row is the label so a click on the text also ticks the box.
export function PdfToggle({
  label,
  hint,
  on,
  onChange,
}: {
  label: string
  hint?: string
  on: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <label className="flex items-start gap-2.5 py-[9px] text-[13.5px] text-ink">
      <Checkbox checked={on} onToggle={() => onChange(!on)} label={label} className="mt-0.5" />
      <span className="min-w-0">
        {label}
        {hint && <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-3">{hint}</span>}
      </span>
    </label>
  )
}
