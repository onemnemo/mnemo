import { AppIcon } from "@/components/icon/AppIcon"
import { formatCount } from "@/i18n/plural"
import { useI18nStore } from "@/i18n/store"
import { cn } from "@/lib/utils"

import type { BetweenModel, RunDeck } from "../../run"

export interface BetweenProps {
  model: BetweenModel
  /** Cards due tomorrow, or null while that is still unknown. */
  tomorrow: number | null
}

/** A deck's own mark, or the neutral stack when it has none, on a quiet square. */
export function DeckMark({
  deck,
  size,
  className,
}: {
  deck: Pick<RunDeck, "icon"> | null
  size: number
  className?: string
}) {
  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className={cn("grid shrink-0 place-items-center rounded-[10px] bg-canvas-sunken leading-none", className)}
    >
      {deck?.icon ? (
        <span style={{ fontSize: Math.round(size * 0.5) }}>{deck.icon}</span>
      ) : (
        <AppIcon name="square-stack" size={Math.round(size * 0.42)} className="text-ink-icon" />
      )}
    </span>
  )
}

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

/** Sets one figure of a translated sentence in the ink colour, wherever the language puts it. */
export function Em({ text, value }: { text: string; value: number }) {
  const shown = formatCount(value, useI18nStore((s) => s.language))
  const at = text.indexOf(shown)
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <b className="font-semibold tabular-nums text-ink">{shown}</b>
      {text.slice(at + shown.length)}
    </>
  )
}
