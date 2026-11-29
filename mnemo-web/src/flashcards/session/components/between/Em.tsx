import { formatCount } from "@/i18n/plural"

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
