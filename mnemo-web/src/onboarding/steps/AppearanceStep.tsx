import { useT } from "@/i18n/useT"
import { THEMES } from "@/lib/themes"
import { AccentRow } from "@/settings/components/custom/AccentRow"
import { ChoiceCard } from "@/settings/components/custom/ChoiceCard"
import { Preview, SystemPreview } from "@/settings/components/custom/ThemeGalleryRow"
import { Block } from "@/settings/components/kit"
import { useThemeStore } from "@/stores/theme"

import { Head } from "./kit"

/**
 * The theme and the accent. Both apply as they are picked, so the screen behind the
 * question is its own preview.
 */
export function AppearanceStep() {
  const t = useT()
  const preference = useThemeStore((s) => s.preference)
  const setPreference = useThemeStore((s) => s.setPreference)

  return (
    <>
      <Head title={t("Onboarding", "LookTitle")} />

      <Block label={t("Onboarding", "Theme")}>
        <div className="grid grid-cols-3 gap-2.5">
          {THEMES.map((option) => (
            <ChoiceCard
              key={option.id}
              name={option.name}
              selected={preference === option.id}
              onSelect={() => setPreference(option.id)}
            >
              <Preview surfaces={option.surfaces} />
            </ChoiceCard>
          ))}
          <ChoiceCard
            name={t("Settings", "ThemeSystem")}
            selected={preference === "system"}
            onSelect={() => setPreference("system")}
          >
            <SystemPreview />
          </ChoiceCard>
        </div>
      </Block>

      <AccentRow title={t("Onboarding", "AccentLabel")} divider={false} />
    </>
  )
}
