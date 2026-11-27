import { QueryClient } from "@tanstack/react-query"

import type { DeckSummaryDto, ForecastDayDto, NoteFolderDto, NoteSummaryDto, StatRecordDto, StatValueDto } from "@/api/types"
import { aggregateDueKey, decksKey, forecastKey } from "@/flashcards/api"
import type { TranslateFn } from "@/i18n/types"
import { noteFoldersKey, noteListKey } from "@/notes/api"

import { deckFanOutKey, statDailyKey, statRecordKey, statRecordsKey, studyDayKeyQuery } from "./api"
import { HISTORY_DAYS } from "./data/useDailyActivity"
import { DEFAULT_DAY_START_HOUR, dayKeyBefore, studyDayKey, studyDayWindow } from "./stats"
import { forecastManifest } from "./widgets/forecast/manifest"
import { RETENTION_FAN_OUT } from "./widgets/flashcard-memory/useFlashcardMemory"
import { LEECHES_FAN_OUT } from "./widgets/leeches/useLeeches"
import { RECORD_CEILING } from "./widgets/recent/useRecent"
import { WEEK_DAYS } from "./widgets/study-goals/goals"
import { usageSummaryManifest } from "./widgets/usage-summary/manifest"

const periodOptions = usageSummaryManifest.settings?.find((setting) => setting.key === "period_days")?.options ?? []
const forecastDays = forecastManifest.settings?.find((setting) => setting.key === "days")

/** The windows the widgets ask for: a day, the goal week, the usage periods and the activity history. */
const SPANS = [...new Set([1, WEEK_DAYS, ...periodOptions.map((option) => Number(option.value)), HISTORY_DAYS])]
/** The forecast horizons seeded: both ends of the setting and one between. */
const FORECAST_DAYS = [forecastDays?.minimum ?? 7, 14, forecastDays?.maximum ?? 30]
const HOUR = 3_600_000

const int = (value: number): StatValueDto => ({ type: "integer", value: String(value) })
const stamp = (at: number): StatValueDto => ({ type: "dateTime", value: new Date(at).toISOString() })

function record(ns: string, kind: string, key: string, fields: Record<string, StatValueDto>, at: number): StatRecordDto {
  return { ns, kind, key, updatedAt: new Date(at).toISOString(), fields }
}

/** A year of study that ends in a twelve day run, with ordinary gaps before it. */
function studyYear(today: string): { day: string; fields: Record<string, StatValueDto> }[] {
  const days: { day: string; fields: Record<string, StatValueDto> }[] = []
  for (let back = 363; back >= 0; back--) {
    const studied = back < 12 || (back !== 12 && (back * 37 + 11) % 10 < 7)
    if (!studied) continue
    const cards = back === 0 ? 32 : 14 + ((back * 53) % 66)
    const minutes = Math.max(4, Math.round(cards / 2.6))
    days.push({
      day: dayKeyBefore(today, back),
      fields: {
        cards_reviewed: int(cards),
        minutes_studied: int(minutes),
        sessions_completed: int(back === 0 ? 2 : 1 + (back % 3)),
        practice_seconds: int(minutes * 60 + 240),
        notes_editor_seconds: int(300 + ((back * 41) % 900)),
        flashcards_module_seconds: int(minutes * 60),
      },
    })
  }
  return days
}

function sampleDecks(t: TranslateFn, now: number): DeckSummaryDto[] {
  const make = (index: number, nameKey: string, counts: [number, number, number], total: number, retention: number): DeckSummaryDto => ({
    id: `sample-deck-${index}`,
    folderId: null,
    name: t("WidgetLibrary", nameKey),
    description: null,
    tags: [],
    presetId: "sample",
    sortOrder: index,
    totalCards: total,
    activeCards: total,
    suspendedCards: 0,
    dueCounts: { new: counts[0], learning: counts[1], due: counts[2], total: counts[0] + counts[1] + counts[2] },
    retentionPercent: retention,
    retentionSampleSize: 400,
    lastStudied: new Date(now - index * 20 * HOUR).toISOString(),
    icon: null,
    createdAt: new Date(now - 90 * 24 * HOUR).toISOString(),
    updatedAt: new Date(now - HOUR).toISOString(),
  })
  return [
    make(1, "SampleDeckOne", [6, 4, 22], 240, 88),
    make(2, "SampleDeckTwo", [0, 2, 11], 180, 91),
    make(3, "SampleDeckThree", [12, 0, 9], 120, 84),
  ]
}

function sampleNotes(t: TranslateFn, now: number): NoteSummaryDto[] {
  const make = (index: number, titleKey: string, hoursAgo: number): NoteSummaryDto => ({
    id: `sample-note-${index}`,
    sid: `sn${index}`,
    ver: 1,
    title: t("WidgetLibrary", titleKey),
    folderId: null,
    parentNoteId: null,
    order: index,
    isFavorite: false,
    createdAt: new Date(now - (hoursAgo + 48) * HOUR).toISOString(),
    modifiedAt: new Date(now - hoursAgo * HOUR).toISOString(),
    emoji: null,
    cover: null,
    coverCrop: null,
    tags: [],
  })
  return [make(1, "SampleNoteOne", 3), make(2, "SampleNoteTwo", 26), make(3, "SampleNoteThree", 75)]
}

/** A query client of invented answers for the library previews, kept apart from the app's. */
export function createSampleClient(t: TranslateFn): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
        gcTime: Infinity,
        refetchOnMount: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
    },
  })

  const now = Date.now()
  const nowDate = new Date(now)
  const today = studyDayKey(nowDate, DEFAULT_DAY_START_HOUR)
  const decks = sampleDecks(t, now)
  const deckIds = decks.map((deck) => deck.id)
  const first = decks[0]

  client.setQueryData(studyDayKeyQuery, { dayStartHour: DEFAULT_DAY_START_HOUR, today })

  const year = studyYear(today)
  for (const span of SPANS) {
    const { from, to } = studyDayWindow(span, nowDate, DEFAULT_DAY_START_HOUR)
    const rows = year.filter((entry) => entry.day >= from && entry.day <= to)
    for (const ns of ["flashcards", "app"]) {
      client.setQueryData(
        statDailyKey(ns, "daily.summary", from, to),
        rows.map((entry) => record(ns, "daily.summary", entry.day, entry.fields, now)),
      )
    }
  }
  client.setQueryData(statRecordKey("app", "totals", "all"), record("app", "totals", "all", { app_launch_count: int(214) }, now))
  client.setQueryData(
    statRecordKey("notes", "totals", "all"),
    record("notes", "totals", "all", { total_notes_created: int(48) }, now),
  )

  client.setQueryData(decksKey, decks)
  client.setQueryData(aggregateDueKey, { new: 18, learning: 6, due: 42, total: 66 })
  for (const days of FORECAST_DAYS) {
    const forecast: ForecastDayDto[] = Array.from({ length: days }, (_, index) => ({
      day: new Date(Date.UTC(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + index)).toISOString().slice(0, 10),
      due: index === 0 ? 48 : 30 + ((index * 7) % 5) * 4,
      new: index === 0 ? 12 : 6 + (index % 3) * 2,
    }))
    client.setQueryData(forecastKey(days), forecast)
  }

  client.setQueryData(deckFanOutKey(RETENTION_FAN_OUT, deckIds), {
    retentionPercent: 88,
    trend: [84, 85, 85, 86, 86, 87, 85, 88, 88, 87, 89, 88, 90, 89],
    trendDeckName: first.name,
  })
  const cards = ["SampleCardOne", "SampleCardTwo", "SampleCardThree"]
  client.setQueryData(deckFanOutKey(LEECHES_FAN_OUT, deckIds), {
    rows: cards.map((key, index) => ({
      cardId: `sample-card-${index + 1}`,
      deckId: first.id,
      deckName: first.name,
      front: t("WidgetLibrary", key),
      lapses: 9 - index * 2,
    })),
    total: cards.length,
  })

  client.setQueryData(
    statRecordsKey("flashcards", "deck.summary", RECORD_CEILING, true),
    decks.map((deck, index) =>
      record("flashcards", "deck.summary", `deck:${deck.id}`, { last_practiced: stamp(now - (index * 22 + 1) * HOUR) }, now),
    ),
  )
  client.setQueryData(noteListKey, sampleNotes(t, now))
  client.setQueryData(noteFoldersKey, [] satisfies NoteFolderDto[])

  return client
}
