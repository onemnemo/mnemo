import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

import { FOLDS_NARROW, TRASH_GRID } from "./grid"

const ROWS = [0, 1, 2, 3, 4]

/** Placeholder rows in the table's own columns, drawn while the first page loads. */
export function TrashSkeletonRows() {
  return (
    <div aria-hidden="true">
      {ROWS.map((row) => (
        <div key={row} className={cn(TRASH_GRID, "min-h-[46px] border-t border-line")}>
          <span />
          <div className="flex min-w-0 items-center gap-2.5 py-2">
            <Skeleton className="size-[17px] shrink-0" />
            <Skeleton className="h-3.5 w-44 max-w-full" />
          </div>
          <Skeleton className={cn("h-3.5 w-28", FOLDS_NARROW)} />
          <Skeleton className="h-3.5 w-16" />
          <Skeleton className="h-3.5 w-14" />
          <span />
        </div>
      ))}
    </div>
  )
}
