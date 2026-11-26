import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"

/** The body of a tile whose widget threw while rendering. The stored row is intact. */
export function UnavailableTile() {
  const t = useT()

  return (
    <div className="flex h-full flex-col items-center justify-center gap-1.5 px-3.5 text-center">
      <AppIcon name="triangle-alert" size={22} strokeWidth={1.5} className="text-ink-icon" />
      <p className="text-[13px] font-medium text-ink-2">{t("Overview", "WidgetUnavailable")}</p>
      <p className="text-[12px] leading-[16px] text-ink-3">{t("Overview", "WidgetUnavailableHint")}</p>
    </div>
  )
}
