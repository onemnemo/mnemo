import { TrashChips } from "./TrashChips"

/** The row of kind chips under the title. The search sits up beside the title. */
export function TrashToolbar({
  kind,
  onKindChange,
  counts,
  total,
  loading,
}: {
  kind: string | null
  onKindChange: (next: string | null) => void
  counts: Record<string, number> | undefined
  total: number | undefined
  loading: boolean
}) {
  return (
    <div className="mt-6 flex min-h-10 items-center">
      <TrashChips kind={kind} onChange={onKindChange} counts={counts} total={total} loading={loading} />
    </div>
  )
}
