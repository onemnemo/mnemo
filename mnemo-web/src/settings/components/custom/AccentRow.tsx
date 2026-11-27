import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { ACCENTS, DEFAULT_ACCENT, resolveAccent } from "@/lib/accents"
import { FOCUS } from "@/components/ui/interaction"
import { swatchRing } from "@/components/ui/swatch-ring"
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
  onFloat = false,
}: {
  title: string
  description?: string
  /** Sits on a floating surface, so the ring gap takes its colour instead of the canvas's. */
  onFloat?: boolean
}) {
  const t = useT()
  const selected = resolveAccent(useSettingValue(ACCENT_SETTING_KEY, DEFAULT_ACCENT))
  const setValue = useSettingsStore((s) => s.setValue)
  const current = ACCENTS.find((accent) => accent.id === selected)

  return (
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
                  swatchRing(isSelected, onFloat),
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
  )
}
