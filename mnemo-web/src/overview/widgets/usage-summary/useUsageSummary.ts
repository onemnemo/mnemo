import { useCallback } from "react"
import { useQueryClient } from "@tanstack/react-query"

import type { StatRecordDto, WidgetInstanceDto } from "@/api/types"

import { statDailyKey, statRecordKey, useStatDaily, useStatRecord } from "../../api"
import { settingInt, settingString } from "../../config/encode"
import { useDayStartHour } from "../../data/useDayStartHour"
import { readInt, studyDayWindow } from "../../stats"
import type { WidgetManifest } from "../manifest"

const APP = "app"
const NOTES = "notes"
const FLASHCARDS = "flashcards"
const TOTALS = "totals"
const DAILY = "daily.summary"

export interface UsageSummaryData {
  state: "loading" | "error" | "ready"
  periodDays: number
  reviewMetric: boolean
  cardsReviewed: number
  launches: number
  notesCreated: number
  practiceSeconds: number
  notesEditorSeconds: number
  flashcardsSeconds: number
  retry: () => void
}

function sum(records: StatRecordDto[] | undefined, field: string): number {
  let total = 0
  for (const record of records ?? []) total += readInt(record.fields, field)
  return total
}

// Day range queries match the desktop's 120-record read only while fewer than 120 newer records exist.
export function useUsageSummary(instance: WidgetInstanceDto, manifest: WidgetManifest): UsageSummaryData {
  const periodDays = Math.max(1, settingInt(manifest, instance.settings, "period_days"))
  const reviewMetric = settingString(manifest, instance.settings, "metric") !== "time_spent"

  const { from, to } = studyDayWindow(periodDays, new Date(), useDayStartHour())

  const appTotals = useStatRecord(APP, TOTALS, "all")
  const notesTotals = useStatRecord(NOTES, TOTALS, "all")
  const appDaily = useStatDaily(APP, DAILY, from, to)
  // Only the card headline needs this window. A disabled query never resolves and stays out of the loading rule.
  const flashcardDaily = useStatDaily(FLASHCARDS, DAILY, from, to, reviewMetric)

  const client = useQueryClient()
  const retry = useCallback(() => {
    void client.invalidateQueries({ queryKey: statRecordKey(APP, TOTALS, "all") })
    void client.invalidateQueries({ queryKey: statRecordKey(NOTES, TOTALS, "all") })
    void client.invalidateQueries({ queryKey: statDailyKey(APP, DAILY, from, to) })
    void client.invalidateQueries({ queryKey: statDailyKey(FLASHCARDS, DAILY, from, to) })
  }, [client, from, to])

  const failed = appTotals.isError || notesTotals.isError || appDaily.isError || (reviewMetric && flashcardDaily.isError)
  const pending =
    appTotals.isPending || notesTotals.isPending || appDaily.isPending || (reviewMetric && flashcardDaily.isPending)

  return {
    state: failed ? "error" : pending ? "loading" : "ready",
    periodDays,
    reviewMetric,
    cardsReviewed: sum(flashcardDaily.data, "cards_reviewed"),
    launches: readInt(appTotals.data?.fields, "app_launch_count"),
    notesCreated: readInt(notesTotals.data?.fields, "total_notes_created"),
    practiceSeconds: sum(appDaily.data, "practice_seconds"),
    notesEditorSeconds: sum(appDaily.data, "notes_editor_seconds"),
    flashcardsSeconds: sum(appDaily.data, "flashcards_module_seconds"),
    retry,
  }
}
