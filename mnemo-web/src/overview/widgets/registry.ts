import type { ComponentType } from "react"

import type { WidgetInstanceDto } from "@/api/types"
import type { TranslateFn } from "@/i18n/types"

import { widgetName, type ManifestLookup, type WidgetManifest } from "./manifest"
import { ActivityWidget } from "./activity/ActivityWidget"
import { activityManifest } from "./activity/manifest"
import { DeckSpotlightWidget } from "./deck-spotlight/DeckSpotlightWidget"
import { deckSpotlightManifest } from "./deck-spotlight/manifest"
import { FlashcardMemoryWidget } from "./flashcard-memory/FlashcardMemoryWidget"
import { flashcardMemoryManifest } from "./flashcard-memory/manifest"
import { ForecastWidget } from "./forecast/ForecastWidget"
import { forecastManifest } from "./forecast/manifest"
import { LeechesWidget } from "./leeches/LeechesWidget"
import { leechesManifest } from "./leeches/manifest"
import { RecentWidget } from "./recent/RecentWidget"
import { recentManifest } from "./recent/manifest"
import { RecentNotesWidget } from "./recent-notes/RecentNotesWidget"
import { recentNotesManifest } from "./recent-notes/manifest"
import { StreakWidget } from "./streak/StreakWidget"
import { streakManifest } from "./streak/manifest"
import { StudyGoalsWidget } from "./study-goals/StudyGoalsWidget"
import { studyGoalsManifest } from "./study-goals/manifest"
import { TodayWidget } from "./today/TodayWidget"
import { todayManifest } from "./today/manifest"
import { UsageSummaryWidget } from "./usage-summary/UsageSummaryWidget"
import { usageSummaryManifest } from "./usage-summary/manifest"

export interface WidgetProps {
  instance: WidgetInstanceDto
  manifest: WidgetManifest
  // A one-column grid widens every tile. Branch on this rather than instance.size.columns.
  renderColumns: number
}

export type WidgetComponent = ComponentType<WidgetProps>

export interface WidgetRegistration {
  manifest: WidgetManifest
  component: WidgetComponent
}

const REGISTRATIONS: readonly WidgetRegistration[] = [
  { manifest: todayManifest, component: TodayWidget },
  { manifest: recentManifest, component: RecentWidget },
  { manifest: streakManifest, component: StreakWidget },
  { manifest: activityManifest, component: ActivityWidget },
  { manifest: forecastManifest, component: ForecastWidget },
  { manifest: flashcardMemoryManifest, component: FlashcardMemoryWidget },
  { manifest: studyGoalsManifest, component: StudyGoalsWidget },
  { manifest: leechesManifest, component: LeechesWidget },
  { manifest: deckSpotlightManifest, component: DeckSpotlightWidget },
  { manifest: recentNotesManifest, component: RecentNotesWidget },
  { manifest: usageSummaryManifest, component: UsageSummaryWidget },
]

const REGISTRY: ReadonlyMap<string, WidgetRegistration> = new Map(
  REGISTRATIONS.map((registration) => [registration.manifest.widgetId, registration]),
)

export function allWidgets(): readonly WidgetRegistration[] {
  return [...REGISTRY.values()]
}

export function findWidget(widgetId: string): WidgetRegistration | undefined {
  return REGISTRY.get(widgetId)
}

export function widgetNameOf(t: TranslateFn, widgetId: string): string {
  const registration = findWidget(widgetId)
  return registration ? widgetName(t, registration.manifest) : widgetId
}

// Must stay unfiltered. A widget id with no entry is dropped from the board.
export const lookupManifest: ManifestLookup = (widgetId) => REGISTRY.get(widgetId)?.manifest
