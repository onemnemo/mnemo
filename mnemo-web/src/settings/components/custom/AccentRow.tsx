import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { ACCENTS, DEFAULT_ACCENT, resolveAccent } from "@/lib/accents"
import { FOCUS } from "@/components/ui/interaction"
import { cn } from "@/lib/utils"
import { ACCENT_SETTING_KEY } from "@/stores/accent"

import { useSettingsStore, useSettingValue } from "../../store"
import { Block } from "../kit"

/**
 * The accent presets. Each swatch carries its own `data-accent`, so it paints that
 * preset's accent for the current theme straight from the tokens.
 */
export function AccentRow({
  title,
  description,
  divider,
}: {
  title: string
  description?: string
  divider: boolean
}) {
  const t = useT()
  const selected = resolveAccent(useSettingValue(ACCENT_SETTING_KEY, DEFAULT_ACCENT))
  const setValue = useSettingsStore((s) => s.setValue)
  const current = ACCENTS.find((accent) => accent.id === selected)

  return (
    <div className={cn(divider && "border-b border-line")}>
      <Block label={title} description={description}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-3" role="group" aria-label={title}>
            {ACCENTS.map((accent) => {
              const isSelected = accent.id === selected
              return (
                <button
                  key={accent.id}
                  type="button"
                  data-accent={accent.id}
                  aria-label={t("Settings", accent.label)}
                  title={t("Settings", accent.label)}
                  aria-pressed={isSelected}
                  onClick={() => void setValue(ACCENT_SETTING_KEY, accent.id)}
                  className={cn(
                    "grid size-6 place-items-center rounded-full bg-accent transition-shadow duration-[var(--duration-fast)]",
                    FOCUS,
                    isSelected
                      ? "shadow-[0_0_0_2.5px_var(--surface-float),0_0_0_4px_var(--ink)]"
                      : "hover:shadow-[0_0_0_2.5px_var(--surface-float),0_0_0_4px_var(--ink-4)]",
                  )}
                >
                  {isSelected ? <AppIcon name="check" size={12} strokeWidth={3} className="text-accent-fg" /> : null}
                </button>
              )
            })}
          </div>
          {current ? <span className="text-[13px] text-ink-3">{t("Settings", current.label)}</span> : null}
        </div>
      </Block>
    </div>
  )
}
