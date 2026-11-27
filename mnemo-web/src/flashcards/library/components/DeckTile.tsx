import type { DeckSummaryDto, ForecastDayDto } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS } from "@/components/ui/interaction"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { tileState, weekBarHeight, weekdayLabel, type TileState } from "../tile-state"
import { tileSummary } from "../tile-summary"
import { DeckMark } from "./DeckMark"
import { DeckRowContextMenu } from "./DeckRowContextMenu"
import { DeckTileActions } from "./DeckTileActions"
import { useDeckMenuEntries } from "./useDeckMenuEntries"

const WEEK = 7
const TALLEST_BAR = 36

/**
 * Today's figure and the next seven days as a small chart. Only today's bar takes a colour. The tile
 * is a plain box with one button stretched over it, so Study and the menu sit beside it, not inside it.
 */
export function DeckTile({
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
  // The grid asks for one more day than the tile shows, so the week is cut here.
  const week = forecast?.slice(0, WEEK)
  const state = tileState(deck, week)
  const idle = state.status === "done" || state.status === "empty"
  const entries = useDeckMenuEntries(deck, idle)

  return (
    <DeckRowContextMenu entries={entries}>
      <div className="group/deck relative flex h-[148px] flex-col justify-between rounded-xl px-4 py-3.5 shadow-[0_0_0_1px_var(--line-soft)] transition-shadow hover:bg-frame-hover has-[:focus-visible]:bg-frame-hover">
        <div className="relative flex min-w-0 items-center gap-[11px]">
          <DeckMark icon={deck.icon} size={34} />
          <div className="min-w-0 flex-1 group-focus-within/deck:pr-[110px] group-hover/deck:pr-[110px] group-has-[[aria-expanded=true]]/deck:pr-[110px] [@media(hover:none)]:pr-[110px]">
            <span className="block truncate text-[14px] font-[550] text-ink" title={deck.name}>
              {deck.name}
            </span>
            <span className="block truncate text-[12.5px] text-ink-3">{folderName ?? t("Flashcards", "NoFolder")}</span>
          </div>
          <DeckTileActions deck={deck} entries={entries} idle={idle} className="absolute right-0 top-1/2 -translate-y-1/2" />
        </div>

        <div className="flex items-end justify-between gap-3">
          <Figure state={state} language={language} />
          <WeekChart deck={deck} state={state} forecast={week} language={language} />
        </div>

        <button
          type="button"
          aria-label={`${deck.name}, ${tileSummary(state, t, language)}`}
          onClick={(event) => onOpen(event.altKey)}
          className={cn("absolute inset-0 cursor-pointer rounded-xl", FOCUS)}
        />
      </div>
    </DeckRowContextMenu>
  )
}

function Figure({ state, language }: { state: TileState; language: string }) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  const big = "block text-[26px] font-[650] tracking-[-0.02em] tabular-nums"
  const small = "mt-[3px] block text-[12.5px] text-ink-3"

  let body
  switch (state.status) {
    case "due":
      body = (
        <>
          <b className={cn(big, "text-due")}>{state.reviews}</b>
          <span className={small}>
            {state.fresh > 0 ? fc("TileDueTodayWithNewFormat", { 0: state.fresh }) : fc("TileDueToday")}
          </span>
        </>
      )
      break
    case "new":
    case "never":
      body = (
        <>
          <b className={big}>{state.fresh}</b>
          <span className={small}>{fc(state.status === "never" ? "TileNewNotStarted" : "TileNewToday")}</span>
        </>
      )
      break
    case "empty":
      body = <b className="block text-[18px] font-[650] text-ink-3">{fc("DeckEmptyTitle")}</b>
      break
    case "done":
      body = state.nextDay ? (
        <>
          <b className={cn(big, "flex items-center gap-1.5 text-ink-3")}>
            <AppIcon name="calendar-days" size={20} className="shrink-0" />
            {weekdayLabel(state.nextDay, language, "short")}
          </b>
          <span className={small}>{fc("TileNextReviews")}</span>
        </>
      ) : (
        <b className="block text-[18px] font-[650] text-ink-3">{fc("DeckCaughtUp")}</b>
      )
      break
  }

  return <div className="min-w-0 leading-[1.1]">{body}</div>
}

function WeekChart({
  deck,
  state,
  forecast,
  language,
}: {
  deck: DeckSummaryDto
  state: TileState
  forecast: readonly ForecastDayDto[] | undefined
  language: string
}) {
  const t = useT()
  const known = forecast !== undefined && forecast.length >= WEEK
  const days = known ? forecast.slice(0, WEEK).map((d) => d.day) : Array.from({ length: WEEK }, (_, i) => String(i))
  const values = days.map((_, i) => (i === 0 ? (state.status === "never" ? 0 : deck.dueCounts.total) : (forecast?.[i]?.due ?? 0)))
  const max = Math.max(1, ...values)
  const todayFill = state.status === "due" ? "bg-due" : state.status === "new" ? "bg-state-new" : "bg-ink-4"

  return (
    <div
      role="img"
      aria-label={t("Flashcards", "TileForecastLabelFormat", {
        0: known ? days.map((day, i) => `${weekdayLabel(day, language, "short")} ${values[i]}`).join(", ") : "",
      })}
      className="grid h-[52px] shrink-0 grid-cols-[repeat(7,11px)] grid-rows-[1fr_auto] items-end gap-x-1.5"
    >
      {values.map((value, i) =>
        value === 0 ? (
          <i key={days[i]} className="block h-0.5 w-[11px] rounded-[2px] bg-line" />
        ) : (
          <i
            key={days[i]}
            className={cn("block w-[11px] rounded-[2px]", i === 0 ? todayFill : "bg-ink-4")}
            style={{ height: weekBarHeight(value, max, TALLEST_BAR) }}
          />
        ),
      )}
      {days.map((day, i) => (
        <em
          key={day}
          className={cn("mt-[5px] text-center text-[10px] not-italic leading-none", i === 0 ? "font-semibold text-ink-2" : "text-ink-4")}
        >
          {known ? weekdayLabel(day, language, "narrow") : null}
        </em>
      ))}
    </div>
  )
}
