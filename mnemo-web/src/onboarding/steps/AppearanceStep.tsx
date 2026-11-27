import { useT } from "@/i18n/useT"
import { AccentRow } from "@/settings/components/custom/AccentRow"
import { ThemeChoices } from "@/settings/components/custom/ThemeChoices"
import { Block } from "@/settings/components/kit"

import { Head } from "./kit"

/**
 * The theme and the accent. Both apply as they are picked, so the screen behind the
 * question is its own preview.
 */
export function AppearanceStep() {
  const t = useT()

  return (
    <>
      <Head title={t("Onboarding", "LookTitle")} />

      <Block label={t("Onboarding", "Theme")}>
        <ThemeChoices />
      </Block>

      <AccentRow title={t("Onboarding", "AccentLabel")} />
    </>
  )
}
