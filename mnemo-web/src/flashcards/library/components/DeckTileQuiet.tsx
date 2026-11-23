import type { DeckSummaryDto, ForecastDayDto } from "@/api/types"
import { formatCount, pluralKey } from "@/i18n/plural"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"

import { tileState, weekdayLabel } from "../tile-state"
import { tileSummary } from "../tile-summary"
import { DeckMark } from "./DeckMark"
import { DeckTileActions } from "./DeckTileActions"
import { DeckTileShell } from "./DeckTileShell"
import { useDeckMenuEntries } from "./useDeckMenuEntries"

/** Today's tile made quiet: filled, two lines for the name, work written out and zeros dropped. */
export function DeckTileQuiet({
  deck,
  folderName,
  forecast,
  onOpen,
}: {
  deck: DeckSummaryDto
  folderName: string | null
  forecast: readonly ForecastDayDto[] | undefined
  onOpen: (peek: boolean) => void
}) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const language = useI18nStore((s) => s.language)
  const state = tileState(deck, forecast)
  const idle = state.status === "done" || state.status === "empty"
  const entries = useDeckMenuEntries(deck, idle)
  const { due, learning } = deck.dueCounts

  return (
    <DeckTileShell
      label={`${deck.name}, ${tileSummary(state, t, language)}`}
      entries={entries}
      onOpen={onOpen}
      className="flex h-[156px] min-w-0 flex-col rounded-xl bg-canvas-sunken p-4 hover:bg-frame-hover hover:shadow-[inset_0_0_0_1px_var(--line)] has-[:focus-visible]:bg-frame-hover has-[:focus-visible]:shadow-[inset_0_0_0_1px_var(--line)]"
    >
      <div className="flex items-start justify-between">
        <DeckMark icon={deck.icon} size={34} className="bg-canvas" />
        <span className="grid justify-items-end">
          <span className="col-start-1 row-start-1 text-[12.5px] tabular-nums text-ink-3 transition-opacity group-hover/deck:opacity-0 group-focus-within/deck:opacity-0 [@media(hover:none)]:opacity-0">
            {fc(pluralKey({ one: "DeckCardCountOne", many: "DeckCardCountMany" }, deck.totalCards), {
              count: formatCount(deck.totalCards),
            })}
          </span>
          <DeckTileActions deck={deck} entries={entries} idle={idle} className="col-start-1 row-start-1" />
        </span>
      </div>

      <span className="mt-3 line-clamp-2 text-[14px] font-semibold leading-[1.3] text-ink" title={deck.name}>
        {deck.name}
      </span>
      <span className="mt-0.5 truncate text-[12.5px] text-ink-3">{folderName ?? fc("NoFolder")}</span>

      <div className="mt-auto flex items-baseline gap-3.5 text-[12.5px] text-ink-3">
        {state.status === "empty" ? (
          <span>{fc("DeckEmptyTitle")}</span>
        ) : state.status === "done" ? (
          <span>{state.nextDay ? fc("TileNextReviewsFormat", { 0: weekdayLabel(state.nextDay, language, "short") }) : fc("DeckCaughtUp")}</span>
        ) : (
          <>
            {due > 0 ? <Work value={due} label={fc("TileLabelDue")} due /> : null}
            {learning > 0 ? <Work value={learning} label={fc("TileLabelLearning")} /> : null}
            {deck.dueCounts.new > 0 ? <Work value={deck.dueCounts.new} label={fc("TileLabelNew")} /> : null}
            {state.status === "never" ? <span>{fc("DeckNotStarted")}</span> : null}
          </>
        )}
      </div>
    </DeckTileShell>
  )
}

function Work({ value, label, due = false }: { value: number; label: string; due?: boolean }) {
  return (
    <span>
      <b className={due ? "mr-1 text-[13.5px] font-[650] tabular-nums text-due" : "mr-1 text-[13.5px] font-[650] tabular-nums text-ink"}>
        {value}
      </b>
      {label}
    </span>
  )
}
