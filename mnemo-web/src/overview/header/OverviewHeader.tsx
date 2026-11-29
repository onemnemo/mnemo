import { useEffect, useState } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { formatDayHeading } from "@/lib/relative-date"
import { useSettingsStore, useSettingValue } from "@/settings/store"

import { useOverviewStore } from "../store"
import { greetingText } from "./greeting"

// Computed on render. A page left open past midnight shows the new date only after it re-renders.
export function OverviewHeader() {
  const t = useT()
  const language = useI18nStore((state) => state.language)
  // Shows a skeleton until the profile loads. A name-less greeting never flashes.
  const settingsLoaded = useSettingsStore((state) => state.loaded)
  const userName = useSettingValue("User.DisplayName", "")
  const isEditMode = useOverviewStore((state) => state.isEditMode)

  // Mount the live region empty and fill it after. Screen readers skip text already in a live region when it appears.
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
      <p role="status" className="sr-only">
        {spoken}
      </p>
    </header>
  )
}
