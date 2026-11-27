import { formatCount } from "@/i18n/plural"

/** Sets one figure of a translated sentence in the ink colour, in the spot the language gave it. */
export function Em({ around: [before, after], value }: { around: readonly [string, string | null]; value: number }) {
  if (after === null) return <>{before}</>
  return (
    <>
      {before}
      <b className="font-semibold tabular-nums text-ink">{formatCount(value)}</b>
      {after}
    </>
  )
}
