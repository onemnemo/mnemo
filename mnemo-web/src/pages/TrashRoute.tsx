import { useT } from "@/i18n/useT"
import { TrashPage } from "@/trash/components/TrashPage"

/** The trash as a page of its own: one list across every module, so it belongs to none of them. */
export function TrashRoute() {
  const t = useT()

  return (
    <div className="mx-auto max-w-[660px] px-10 pb-24 pt-9">
      <h1 className="text-[24px] font-bold tracking-[-0.015em] text-ink">{t("Settings", "TrashCategoryTitle")}</h1>
      <p className="mt-0.5 text-ink-2">{t("Settings", "TrashSubtitle")}</p>
      <TrashPage />
    </div>
  )
}
