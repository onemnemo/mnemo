import { useCallback, useMemo } from "react"
import { useQueryClient } from "@tanstack/react-query"

import type { StatRecordDto } from "@/api/types"

import { statDailyKey, useStatDaily } from "../api"
import { dayKeyBefore, readInt, studyDayKey, studyDayWindow } from "../stats"
import { useDayStartHour } from "./useDayStartHour"

const NS = "flashcards"
const DAILY = "daily.summary"

// Shared by the heatmap and the streak so they read one query key.
export const HISTORY_DAYS = 364

export interface ActivityDay {
  // Study day key in yyyy-MM-dd form.
  day: string
  reviews: number
  minutes: number
  sessions: number
}

export interface DailyActivityData {
  state: "loading" | "error" | "ready"
  // Always days entries, oldest first. Today is last.
  days: ActivityDay[]
  retry: () => void
}

const EMPTY_DAY = (day: string): ActivityDay => ({ day, reviews: 0, minutes: 0, sessions: 0 })

export function fillActivityWindow(
  records: readonly Pick<StatRecordDto, "key" | "fields">[],
  days: number,
  now: Date,
  dayStartHour: number,
): ActivityDay[] {
  const byDay = new Map<string, ActivityDay>()
  for (const record of records) {
    byDay.set(record.key, {
      day: record.key,
      reviews: readInt(record.fields, "cards_reviewed"),
      minutes: readInt(record.fields, "minutes_studied"),
      sessions: readInt(record.fields, "sessions_completed"),
    })
  }

  const span = Math.max(1, Math.trunc(days))
  const today = studyDayKey(now, dayStartHour)
  const filled: ActivityDay[] = []
  for (let offset = span - 1; offset >= 0; offset--) {
    const key = dayKeyBefore(today, offset)
    filled.push(byDay.get(key) ?? EMPTY_DAY(key))
  }
  return filled
}

// Derived on each render so a board open across the rollover hour moves to the new day.
export function useDailyActivity(days: number): DailyActivityData {
  const dayStartHour = useDayStartHour()
  const { from, to } = studyDayWindow(days, new Date(), dayStartHour)
  const daily = useStatDaily(NS, DAILY, from, to)

  const client = useQueryClient()
  const retry = useCallback(
    () => void client.invalidateQueries({ queryKey: statDailyKey(NS, DAILY, from, to) }),
    [client, from, to],
  )

  const records = daily.data
  const filled = useMemo(
    () => (records === undefined ? [] : fillActivityWindow(records, days, new Date(), dayStartHour)),
    [records, days, dayStartHour],
  )

  return {
    // Only a failed read is an error. A window with no study is zeroes.
    state: daily.isError ? "error" : daily.isPending ? "loading" : "ready",
    days: filled,
    retry,
  }
}
