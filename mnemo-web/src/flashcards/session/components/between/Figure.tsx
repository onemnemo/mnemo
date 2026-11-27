import { cn } from "@/lib/utils"

/** A figure over its label, for the numbers on the right of a card or row. */
export function Figure({
  testId,
  value,
  unit,
  label,
  tone,
}: {
  testId?: string
  value: string
  unit?: string
  label: string
  tone?: "due"
}) {
  return (
    <div className="text-right leading-tight">
      <div data-figure={testId} className={cn("text-[17px] font-semibold tabular-nums", tone === "due" ? "text-due" : "text-ink")}>
        {value}
        {unit ? <span className="ml-[3px] text-[13px] font-medium">{unit}</span> : null}
      </div>
      <div className="mt-0.5 text-[12px] text-ink-3">{label}</div>
    </div>
  )
}
