import { useT } from "@/i18n/useT"

import { rowDescription, rowTitle } from "../labels"
import type { CustomRow as CustomRowSchema } from "../types"
import { AboutIdentityRow } from "./custom/AboutIdentityRow"
import { AccentRow } from "./custom/AccentRow"
import { CheckForUpdatesRow } from "./custom/CheckForUpdatesRow"
import { DayStartHourRow } from "./custom/DayStartHourRow"
import { LanguageRow } from "./custom/LanguageRow"
import { LogoGalleryRow } from "./custom/LogoGalleryRow"
import { SharedLimitRow } from "./custom/SharedLimitRow"
import { ProfileColourRow } from "./custom/ProfileColourRow"
import { ProfilePictureRow } from "./custom/ProfilePictureRow"
import { ReduceMotionRow } from "./custom/ReduceMotionRow"
import { ReleaseChannelRow } from "./custom/ReleaseChannelRow"
import { ThemeGalleryRow } from "./custom/ThemeGalleryRow"

export function CustomRow({ row }: { row: CustomRowSchema }) {
  const t = useT()
  const title = rowTitle(row, t)
  const description = rowDescription(row, t) || undefined
  const shared = { title, description }

  switch (row.id) {
    case "language":
      return <LanguageRow {...shared} />

    case "theme-gallery":
      return <ThemeGalleryRow {...shared} />

    case "reduce-motion":
      return <ReduceMotionRow {...shared} />

    case "accent-picker":
      return <AccentRow {...shared} onFloat />

    case "logo-gallery":
      return <LogoGalleryRow {...shared} />

    case "profile-picture":
      return <ProfilePictureRow {...shared} />

    case "profile-colour":
      return <ProfileColourRow {...shared} />

    case "check-for-updates":
      return <CheckForUpdatesRow title={title} />

    case "release-channel":
      return <ReleaseChannelRow {...shared} />

    case "day-start-hour":
      return <DayStartHourRow {...shared} />

    case "shared-limit":
      return <SharedLimitRow {...shared} />

    case "about-identity":
      return <AboutIdentityRow />
  }

  // The never annotation makes a missing case a build failure.
  const unhandled: never = row.id
  throw new Error(`[settings] no renderer for custom row "${String(unhandled)}"`)
}
