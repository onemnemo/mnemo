import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

import { BACK_CELL, ROW_GRID } from "./rowLayout"

const ROWS = 10

/** The header's shape while the deck summary loads: title, facts strip and the actions. */
export function DeckHeaderSkeleton() {
  return (
    <header className="mt-2 flex items-start justify-between gap-4" aria-hidden>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <Skeleton className="size-8 rounded-lg" />
          <Skeleton className="h-6 w-56" />
        </div>
        <Skeleton className="mt-3 h-4 w-80 max-w-full" />
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Skeleton className="h-8 w-24 rounded-lg" />
        <Skeleton className="h-8 w-[88px] rounded-lg" />
        <Skeleton className="size-8 rounded-lg" />
      </div>
    </header>
  )
}

/** Search and the state chips, as blocks. */
export function DeckToolbarSkeleton() {
  return (
    <div className="mt-6 flex flex-wrap items-center gap-2" aria-hidden>
      <Skeleton className="h-8 w-[240px] rounded-lg" />
      <Skeleton className="h-8 w-64 rounded-lg" />
    </div>
  )
}

/** Rows on the table's own track, so the page does not shift when the cards arrive. */
export function CardTableSkeleton() {
  return (
    <div className="mt-3" aria-hidden>
      <div className={cn(ROW_GRID, "h-8 border-b border-line-soft")} />
      {Array.from({ length: ROWS }, (_, i) => (
        <div key={i} className={cn(ROW_GRID, "h-11 border-b border-line-soft")}>
          <Skeleton className="size-[15px] rounded-[4px]" />
          <span />
          <Skeleton className="h-3.5 w-[70%]" />
          <span className={BACK_CELL}>
            <Skeleton className="h-3.5 w-[60%]" />
          </span>
          <Skeleton className="h-3.5 w-14" />
          <Skeleton className="ml-auto h-3.5 w-10" />
          <Skeleton className="ml-auto h-3.5 w-4" />
          <span />
        </div>
      ))}
    </div>
  )
}
