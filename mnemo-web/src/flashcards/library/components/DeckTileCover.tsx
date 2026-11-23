import type { DeckCoverDto, DeckSummaryDto, ForecastDayDto } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { CardText } from "../../CardText"
import { maskCloze } from "../../study"
import { tileState, weekdayLabel, type TileState } from "../tile-state"
import { tileSummary } from "../tile-summary"
import { DeckMark } from "./DeckMark"
import { DeckTileActions } from "./DeckTileActions"
import { DeckTileShell, TILE_RING_ON_HOVER } from "./DeckTileShell"
import { useDeckMenuEntries } from "./useDeckMenuEntries"

/** A deck shown as its first card, cut off by the footer like a card in a box. */
export function DeckTileCover({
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
  const language = useI18nStore((s) => s.language)
  const state = tileState(deck, forecast)
  const idle = state.status === "done" || state.status === "empty"
  const entries = useDeckMenuEntries(deck, idle)

  return (
    <DeckTileShell
      label={`${deck.name}, ${tileSummary(state, t, language)}`}
      entries={entries}
      onOpen={onOpen}
      className={cn(
        "flex h-[194px] flex-col overflow-hidden rounded-xl bg-canvas shadow-[0_0_0_1px_var(--line)]",
        TILE_RING_ON_HOVER,
      )}
    >
      <div className="relative h-32 shrink-0 overflow-hidden bg-canvas-sunken shadow-[inset_0_-1px_0_var(--line)]">
        <CoverCard cover={deck.cover ?? null} />
        <DeckTileActions deck={deck} entries={entries} idle={idle} className="absolute right-3 top-3" />
      </div>

      <div className="flex flex-1 items-center gap-3 pl-4 pr-3.5">
        <DeckMark icon={deck.icon} size={34} />
        <div className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-[550] text-ink" title={deck.name}>
            {deck.name}
          </span>
          <span className="flex items-center gap-1.5 text-[12.5px] text-ink-3">
            <AppIcon name="common/folder" size={13} className="shrink-0" />
            <span className="truncate">{folderName ?? t("Flashcards", "NoFolder")}</span>
          </span>
        </div>
        <Status state={state} />
      </div>
    </DeckTileShell>
  )
}

const BLANK =
  "inline-block h-[15px] min-w-[46px] rounded bg-[color-mix(in_oklab,var(--accent)_22%,transparent)] align-[-2px] shadow-[inset_0_-1.5px_0_var(--accent)]"

function CoverCard({ cover }: { cover: DeckCoverDto | null }) {
  if (!cover) return null

  return (
    <div className="absolute left-6 right-6 top-6 h-[130px] overflow-hidden rounded-[10px] bg-surface-float px-5 py-[18px] text-[14.5px] font-medium leading-[1.4] text-ink shadow-[0_0_0_1px_var(--line)]">
      {cover.type === "occlusion" ? (
        <AppIcon name="common/image" size={13} className="absolute right-3 top-2.5 text-ink-4" />
      ) : null}
      <div className="line-clamp-2 [&_p]:m-0 [&_ul]:m-0">
        <CardText blank={cover.type === "cloze" ? <span className={BLANK} /> : undefined}>
          {cover.type === "cloze" ? maskCloze(cover.front) : cover.front}
        </CardText>
      </div>
    </div>
  )
}

function Status({ state }: { state: TileState }) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const language = useI18nStore((s) => s.language)

  const quiet = "block text-[13.5px] font-[550] text-ink-3"
  const sub = "block text-[12px] text-ink-3"

  let body
  switch (state.status) {
    case "due":
      body = (
        <>
          <b className="block text-[15px] font-[650] tabular-nums text-due">{state.reviews}</b>
          <span className={sub}>{fc("TileLabelDue")}</span>
        </>
      )
      break
    case "new":
      body = (
        <>
          <b className="block text-[15px] font-[650] tabular-nums text-ink-2">{state.fresh}</b>
          <span className={sub}>{fc("TileLabelNew")}</span>
        </>
      )
      break
    case "never":
      body = (
        <>
          <b className={cn(quiet, "tabular-nums")}>{fc("SummaryNewFormat", { 0: state.fresh })}</b>
          <span className={sub}>{fc("TileLabelNotStarted")}</span>
        </>
      )
      break
    case "empty":
      body = <b className={quiet}>{fc("DeckEmptyTitle")}</b>
      break
    case "done":
      body = state.nextDay ? (
        <>
          <b className={quiet}>{weekdayLabel(state.nextDay, language, "short")}</b>
          <span className={sub}>{fc("TileLabelNextDue")}</span>
        </>
      ) : (
        <b className={quiet}>{fc("DeckCaughtUp")}</b>
      )
      break
  }

  return <div className="shrink-0 text-right leading-[1.2]">{body}</div>
}
