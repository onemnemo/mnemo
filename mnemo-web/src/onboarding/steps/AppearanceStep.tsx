import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS } from "@/components/ui/interaction"
import { useT } from "@/i18n/useT"
import { ACCENTS, DEFAULT_ACCENT, resolveAccent } from "@/lib/accents"
import { THEMES, type ThemePreference, type ThemeSurfaces } from "@/lib/themes"
import { cn } from "@/lib/utils"
import { useSettingsStore, useSettingValue } from "@/settings/store"
import { ACCENT_SETTING_KEY } from "@/stores/accent"
import { useThemeStore } from "@/stores/theme"

import { Head } from "./kit"

function Swatch({ surfaces }: { surfaces: ThemeSurfaces }) {
  return (
    <span className="absolute inset-0" style={{ background: surfaces.canvas }}>
      <i className="absolute left-[5px] top-1.5 h-0.5 w-[11px] rounded-[1px] opacity-60" style={{ background: surfaces.ink }} />
      <i className="absolute left-[5px] top-[11px] h-0.5 w-[7px] rounded-[1px] opacity-60" style={{ background: surfaces.ink }} />
    </span>
  )
}

function ThemeRow({
  selected,
  label,
  onSelect,
  children,
}: {
  selected: boolean
  label: string
  onSelect: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex h-[50px] w-full items-center gap-3 rounded-[10px] px-3.5 text-left text-[14.5px] font-[550] text-ink transition-shadow duration-[var(--duration-fast)]",
        "shadow-[inset_0_0_0_1px_var(--line)] hover:shadow-[inset_0_0_0_1px_var(--ink-4)] aria-pressed:shadow-[inset_0_0_0_1.5px_var(--ink)]",
        FOCUS,
      )}
    >
      <span className="relative h-5 w-[26px] flex-none overflow-hidden rounded-[5px]">
        {children}
        <span className="absolute inset-0 rounded-[5px] shadow-[inset_0_0_0_1px_var(--line)]" />
      </span>
      <span className="flex-1">{label}</span>
      {selected ? <AppIcon name="check" size={16} strokeWidth={2} /> : null}
    </button>
  )
}

export function AppearanceStep() {
  const t = useT()
  const preference = useThemeStore((s) => s.preference)
  const setPreference = useThemeStore((s) => s.setPreference)
  const accent = resolveAccent(useSettingValue(ACCENT_SETTING_KEY, DEFAULT_ACCENT))
  const setValue = useSettingsStore((s) => s.setValue)
  const light = THEMES.find((theme) => theme.id === "light")!
  const dark = THEMES.find((theme) => theme.id === "dark")!

  const choices: { id: ThemePreference; label: string; swatch: ReactNode }[] = [
    { id: "dark", label: t("GlobalSearch", "ChoiceDark"), swatch: <Swatch surfaces={dark.surfaces} /> },
    { id: "light", label: t("GlobalSearch", "ChoiceLight"), swatch: <Swatch surfaces={light.surfaces} /> },
    {
      id: "system",
      label: t("Settings", "ThemeSystem"),
      swatch: (
        <>
          <Swatch surfaces={dark.surfaces} />
          <span className="absolute inset-0" style={{ clipPath: "polygon(100% 0, 100% 100%, 0 100%)" }}>
            <Swatch surfaces={light.surfaces} />
          </span>
        </>
      ),
    },
  ]

  return (
    <div className="flex w-full flex-col items-center">
      <Head title={t("Onboarding", "LookTitle")} className="mb-7" />

      <div className="flex w-[340px] max-w-full flex-col gap-1.5" role="group" aria-label={t("Onboarding", "Theme")}>
        {choices.map((choice) => (
          <ThemeRow
            key={choice.id}
            selected={preference === choice.id}
            label={choice.label}
            onSelect={() => setPreference(choice.id)}
          >
            {choice.swatch}
          </ThemeRow>
        ))}
      </div>

      <div className="mb-2.5 mt-[26px] text-[13px] font-medium text-ink-3">{t("Onboarding", "AccentLabel")}</div>
      <div className="flex flex-wrap items-center justify-center gap-2.5" role="group" aria-label={t("Onboarding", "AccentLabel")}>
        {ACCENTS.map((each) => {
          const selected = each.id === accent
          return (
            <button
              key={each.id}
              type="button"
              data-accent={each.id}
              aria-label={t("Settings", each.label)}
              title={t("Settings", each.label)}
              aria-pressed={selected}
              onClick={() => void setValue(ACCENT_SETTING_KEY, each.id)}
              className={cn(
                "size-[22px] rounded-full bg-accent transition-shadow duration-[var(--duration-fast)]",
                selected
                  ? "shadow-[0_0_0_2px_var(--canvas),0_0_0_3.5px_var(--accent)]"
                  : "hover:shadow-[0_0_0_2px_var(--canvas),0_0_0_3.5px_var(--ink-4)]",
                FOCUS,
              )}
            />
          )
        })}
      </div>
    </div>
  )
}
