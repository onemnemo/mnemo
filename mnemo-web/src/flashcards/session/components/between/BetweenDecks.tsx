import type { BetweenProps } from "@/flashcards/session/run"

import { BetweenSet } from "./BetweenSet"

/** What fills the middle of the study screen between two decks. */
export function BetweenDecks(props: BetweenProps) {
  return (
    <div data-between className="scroll-thin flex min-h-0 w-full max-w-[720px] flex-1 flex-col overflow-y-auto py-6">
      <div className="my-auto">
        <BetweenSet {...props} />
      </div>
    </div>
  )
}
