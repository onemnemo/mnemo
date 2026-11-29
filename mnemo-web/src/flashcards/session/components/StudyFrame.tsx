import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

import { Swap } from "./Swap"

export function StudyFrame({
  occlusion,
  revealed,
  card,
  bar,
  hints,
}: {
  occlusion: boolean
  revealed: boolean
  card: ReactNode
  bar: readonly [before: ReactNode, after: ReactNode]
  hints: readonly [before: ReactNode, after: ReactNode]
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center px-6">
      <div
        data-card-column
        className={cn(
          "scroll-thin flex min-h-0 w-full max-w-[720px] flex-1 flex-col overflow-y-auto",
          occlusion ? "justify-start pt-6 pb-3" : "pb-6",
        )}
      >
        {card}
      </div>
      <div className="flex w-full max-w-[720px] shrink-0 flex-col gap-3 pb-8">
        <Swap second={revealed} className="h-11" first={bar[0]} next={bar[1]} />
        <Swap second={revealed} className="min-h-5" first={hints[0]} next={hints[1]} />
      </div>
    </div>
  )
}
