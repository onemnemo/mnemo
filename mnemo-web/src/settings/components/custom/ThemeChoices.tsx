import { useT } from "@/i18n/useT"
import { THEMES } from "@/lib/themes"
import { useThemeStore } from "@/stores/theme"

import { ChoiceCard } from "./ChoiceCard"
import { SystemThemePreview } from "./SystemThemePreview"
import { ThemePreview } from "./ThemePreview"

/** The theme cards: each catalog theme, then Match system. */
export function ThemeChoices({ notes = false }: { notes?: boolean }) {
  const t = useT()
  const preference = useThemeStore((s) => s.preference)
  const setPreference = useThemeStore((s) => s.setPreference)

  return (
    <div className="grid grid-cols-3 gap-2.5">
      {THEMES.map((option) => (
        <ChoiceCard
          key={option.id}
          name={option.name}
          note={notes ? option.description : undefined}
          selected={preference === option.id}
          onSelect={() => setPreference(option.id)}
        >
          <ThemePreview surfaces={option.surfaces} />
        </ChoiceCard>
      ))}

      <ChoiceCard
        name={t("Settings", "ThemeSystem")}
        note={notes ? t("Settings", "ThemeSystemNote") : undefined}
        selected={preference === "system"}
        onSelect={() => setPreference("system")}
      >
        <SystemThemePreview />
      </ChoiceCard>
    </div>
  )
}
