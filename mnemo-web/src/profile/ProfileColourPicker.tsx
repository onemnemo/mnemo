import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS } from "@/components/ui/interaction"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { PROFILE_COLOURS, profileColour, type ProfileColour } from "./profile-colours"

export function ProfileColourPicker({
  value,
  onChange,
  size = "sm",
  onFloat = false,
}: {
  value: string
  onChange: (value: ProfileColour) => void
  size?: "sm" | "md"
  /** Sits on a floating surface, so the ring gap takes its colour instead of the canvas's. */
  onFloat?: boolean
}) {
  const t = useT()
  const selected = profileColour(value)

  return (
    <div className="flex items-center gap-3">
      {PROFILE_COLOURS.map((colour) => (
        <button
          key={colour.id}
          type="button"
          aria-label={t("Settings", colour.label)}
          title={t("Settings", colour.label)}
          aria-pressed={selected === colour.id}
          onClick={() => onChange(colour.id)}
          className={cn(
            "grid place-items-center rounded-full text-avatar-fg transition-shadow duration-[var(--duration-fast)]",
            FOCUS,
            size === "sm" ? "size-6" : "size-7",
            selected === colour.id
              ? onFloat
                ? "shadow-[0_0_0_2.5px_var(--surface-float),0_0_0_4px_var(--ink)]"
                : "shadow-[0_0_0_2.5px_var(--canvas),0_0_0_4px_var(--ink)]"
              : onFloat
                ? "hover:shadow-[0_0_0_2.5px_var(--surface-float),0_0_0_4px_var(--ink-4)]"
                : "hover:shadow-[0_0_0_2.5px_var(--canvas),0_0_0_4px_var(--ink-4)]",
          )}
          style={{ background: colour.background }}
        >
          {selected === colour.id ? <AppIcon name="check" size={12} strokeWidth={3} /> : null}
        </button>
      ))}
    </div>
  )
}
