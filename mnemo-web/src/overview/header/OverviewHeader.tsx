import { useEffect, useState } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { formatDayHeading } from "@/lib/relative-date"
import { useSettingsStore, useSettingValue } from "@/settings/store"

import { useOverviewStore } from "../store"
import { greetingText } from "./greeting"

/**
 * The page header: a centred greeting over today's date.
 *
 * The mode's buttons live in the page bar, and the customize hint is spoken rather than drawn, so
 * the heading never moves when the board goes into edit mode.
 *
 * Both lines are recomputed on render rather than on a timer. A page left open across midnight or
 * across 18:00 keeps yesterday's date and the old greeting until something else re-renders it,
 * which is a fair trade against a timer that exists to update two lines of decoration.
 */
export function OverviewHeader() {
  const t = useT()
  const language = useI18nStore((state) => state.language)
  // The greeting stays blank until the profile resolves, so a name-less "Good evening" cannot flash
  // before the name arrives. Blank is the right suppression and the wrong rendering of it: a
  // skeleton holds the same line without looking like a failure.
  const settingsLoaded = useSettingsStore((state) => state.loaded)
  const userName = useSettingValue("User.DisplayName", "")
  const isEditMode = useOverviewStore((state) => state.isEditMode)

  // The region is mounted empty and filled after, because a screen reader skips text that is
  // already in a live region when it appears.
  const [spoken, setSpoken] = useState("")
  useEffect(() => setSpoken(isEditMode ? t("Overview", "EditingHint") : ""), [isEditMode, t])

  const now = new Date()

  return (
    <header className="mb-10 flex min-w-0 flex-col items-center text-center">
      {settingsLoaded ? (
        <h1 className="max-w-full truncate text-[30px] font-bold tracking-[-0.018em] text-ink max-md:text-[26px]">
          {greetingText(now, userName, t)}
        </h1>
      ) : (
        <Skeleton className="h-9 w-72 max-w-full" />
      )}
      <p className="mt-1 text-ink-3">{formatDayHeading(now, language)}</p>
      {/* Read out when customizing starts, since the tiles show their controls only on hover. */}
      <p role="status" className="sr-only">
        {spoken}
      </p>
    </header>
  )
}
