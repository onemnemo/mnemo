import type { ReactNode } from "react"

import type { DeckSummaryDto } from "@/api/types"
import { EmojiPickerButton } from "@/components/emoji/EmojiPickerButton"
import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { Button } from "@/components/ui/button"
import { formatCount, pluralKey } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { formatRelative } from "@/lib/relative-date"

import { useUpdateDeck } from "../../api"
import { RETENTION_WARN, retentionReading } from "../../bits"
import { useCardEditor } from "../../editor/store"
import { estimatedMinutes } from "../../library/tree"
import { useAheadCounts } from "../study-menu"
import { DeckMenu } from "./DeckMenu"
import { DueBuckets } from "./DueBuckets"
import { StudySplitButton } from "./StudySplitButton"

/**
 * Deck name, one strip of facts, and the page's actions.
 *
 * The counts here come from the deck summary and are clipped to the preset's daily
 * budget, so they can read lower than the number of rows the matching filter chip
 * turns up in the table below. That is the desktop's behaviour: this line answers
 * "what will I study today", the filter answers "what is in this deck".
 */
export function DeckHeader({ deck }: { deck: DeckSummaryDto }) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const openAdd = useCardEditor((state) => state.openAdd)
  const updateDeck = useUpdateDeck()

  const { total: work } = deck.dueCounts
  const ahead = useAheadCounts(deck.id)
  const retention = retentionReading(deck.retentionPercent, deck.retentionSampleSize)

  // The header is a full replace, so the fields that are not changing have to be
  // sent back as they are or the update clears them.
  const setIcon = (icon: string | null) =>
    void updateDeck.mutateAsync({
      id: deck.id,
      name: deck.name,
      description: deck.description,
      tags: deck.tags,
      icon,
    })

  return (
    <header className="mt-2">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          {/* The icon is the affordance for changing it, with no separate control,
              and the empty state is just as clickable. */}
          <h1 className="flex min-w-0 items-center gap-2 text-[22px] font-semibold tracking-[-0.02em] text-ink">
            <EmojiPickerButton
              value={deck.icon}
              context={deck.name}
              onChange={setIcon}
              fallback="square-stack"
              label={deck.icon ? fc("ChangeDeckIcon") : fc("AddDeckIcon")}
              size={32}
              glyphSize={18}
              className="-ml-1"
            />
            <span className="truncate" title={deck.name}>
              {deck.name}
            </span>
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button variant="ghost" icon={<AppIcon name="plus" size={14} strokeWidth={1.9} />} onClick={() => openAdd(deck.id)}>
            {fc("DeckAddCards")}
          </Button>
          <StudySplitButton
            deckId={deck.id}
            dueCount={work}
            cramDueCount={deck.dueCounts.learning + deck.dueCounts.due}
            allCount={deck.activeCards}
            ahead3={ahead.ahead3}
            ahead7={ahead.ahead7}
          />
          <DeckMenu deck={deck} />
        </div>
      </div>

      {/* One strip of small facts, each with its own mark and space between them rather than dots. */}
      <div className="mt-2.5 ml-9 flex flex-wrap items-center gap-x-[18px] gap-y-1.5 text-[13px] text-ink-3">
        <Fact icon="layers">
          {fc(pluralKey({ one: "DeckCardCountOne", many: "DeckCardCountMany" }, deck.totalCards), { count: formatCount(deck.totalCards) })}
        </Fact>

        {work > 0 ? (
          <Fact icon="clock">
            <span className="flex flex-wrap items-center gap-x-3">
              <DueBuckets counts={deck.dueCounts} />
              <span>{fc("EstimatedMinutesFormat", { 0: estimatedMinutes(work) })}</span>
            </span>
          </Fact>
        ) : (
          <Fact icon="circle-check">{fc("DeckCaughtUp")}</Fact>
        )}

        {/* No reviews to measure is not 0% remembered, so a small sample shows nothing at all.
            lastStudied cannot answer this: it is a lifetime timestamp, while the score is
            measured over a window that may hold nothing. */}
        {retention !== null ? (
          <span className="flex items-center gap-2">
            <span aria-hidden className="h-[5px] w-16 overflow-hidden rounded-full bg-canvas-sunken">
              <span
                className={cn("block h-full rounded-full", retention < RETENTION_WARN ? "bg-state-learn" : "bg-ink-2")}
                style={{ width: `${Math.min(100, Math.max(0, retention))}%` }}
              />
            </span>
            {fc("DeckRetentionFormat", { 0: retention })}
          </span>
        ) : null}

        <Fact icon="calendar-clock">
          {deck.lastStudied
            ? fc("DeckLastStudiedFormat", { 0: formatRelative(deck.lastStudied, Date.now(), t) })
            : fc("DeckNeverStudied")}
        </Fact>
      </div>
    </header>
  )
}

function Fact({ icon, className, children }: { icon: IconName; className?: string; children: ReactNode }) {
  return (
    <span className={cn("flex items-center gap-1.5", className)}>
      <AppIcon name={icon} size={14} className="shrink-0 text-ink-3" />
      {children}
    </span>
  )
}
