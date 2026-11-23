import type { DueCountsDto } from "@/api/types"

import type { CountKind } from "../bits"

export interface DueBucket {
  kind: CountKind
  count: number
}

/** The kinds of work a deck has waiting, in the library's order, without the ones at zero. */
export function dueBuckets(counts: DueCountsDto): DueBucket[] {
  const all: DueBucket[] = [
    { kind: "new", count: counts.new },
    { kind: "learning", count: counts.learning },
    { kind: "due", count: counts.due },
  ]
  return all.filter((bucket) => bucket.count > 0)
}
