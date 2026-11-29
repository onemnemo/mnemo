import { useCallback } from "react"
import { useQueryClient } from "@tanstack/react-query"

import type { WidgetInstanceDto } from "@/api/types"

import { statDailyKey, useStatDaily } from "../../api"
import { settingInt, settingString } from "../../config/encode"
import { useDayStartHour } from "../../data/useDayStartHour"
import { readInt, studyDayWindow } from "../../stats"
import type { WidgetManifest } from "../manifest"
import { buildStudyGoals, WEEK_DAYS, type StudyGoal } from "./goals"

const NS = "flashcards"
const DAILY = "daily.summary"

export interface StudyGoalsData {
  state: "loading" | "error" | "ready"
  goals: StudyGoal[]
  retry: () => void
}

// One day range read replaces the desktop's per-day reads. Sums still match because days with no study have no record.
export function useStudyGoals(instance: WidgetInstanceDto, manifest: WidgetManifest): StudyGoalsData {
  const weekly = settingString(manifest, instance.settings, "goal_type") === "weekly"
  const minutesFirst = settingString(manifest, instance.settings, "metric") === "minutes"
  const targets = {
    cards: settingInt(manifest, instance.settings, "target_cards"),
    sessions: settingInt(manifest, instance.settings, "target_sessions"),
    minutes: settingInt(manifest, instance.settings, "target_minutes"),
  }

  // Derived on each render. A board left open past the rollover hour moves to the new window.
  const { from, to } = studyDayWindow(weekly ? WEEK_DAYS : 1, new Date(), useDayStartHour())
  const daily = useStatDaily(NS, DAILY, from, to)

  const client = useQueryClient()
  const retry = useCallback(
    () => void client.invalidateQueries({ queryKey: statDailyKey(NS, DAILY, from, to) }),
    [client, from, to],
  )

  const totals = { cards: 0, sessions: 0, minutes: 0 }
  for (const record of daily.data ?? []) {
    totals.cards += readInt(record.fields, "cards_reviewed")
    totals.sessions += readInt(record.fields, "sessions_completed")
    totals.minutes += readInt(record.fields, "minutes_studied")
  }

  return {
    // Only a failed read is an error. A window nobody studied shows zero bars.
    state: daily.isError ? "error" : daily.isPending ? "loading" : "ready",
    goals: buildStudyGoals(totals, { weekly, minutesFirst, targets }),
    retry,
  }
}
