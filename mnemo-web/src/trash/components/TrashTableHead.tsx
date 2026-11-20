import { AppIcon } from "@/components/icon/AppIcon"
import { Checkbox } from "@/components/ui/checkbox"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { SelectStrip, STRIP_HOVER } from "../../flashcards/browse/components/SelectStrip"
import { FOLDS_NARROW, TRASH_GRID } from "./grid"

/** The column titles. */
export function TrashTableHead({
  checked,
  hasEntries,
  anySelected,
  onToggleAll,
}: {
  checked: boolean | "indeterminate"
  hasEntries: boolean
  anySelected: boolean
  onToggleAll: () => void
}) {
  const t = useT()

  return (
    <div role="row" className={cn(TRASH_GRID, "min-h-[34px] border-t border-line text-[13px] text-ink-3")}>
      <span role="columnheader" className="grid self-stretch">
        {hasEntries ? (
          <SelectStrip onToggle={onToggleAll} className="">
            <Checkbox
              label={t("Trash", "SelectAll")}
              checked={checked}
              onToggle={onToggleAll}
              className={cn(
                checked === false && STRIP_HOVER,
                !anySelected && "opacity-0 hover:opacity-100 group-hover/strip:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
              )}
            />
          </SelectStrip>
        ) : null}
      </span>
      <span role="columnheader">{t("Trash", "ColName")}</span>
      <span role="columnheader" className={cn("flex items-center gap-[7px]", FOLDS_NARROW)}>
        <AppIcon name="folder" size={15} strokeWidth={1.7} />
        {t("Trash", "ColFrom")}
      </span>
      <span role="columnheader" className="flex items-center gap-[7px]">
        <AppIcon name="clock" size={15} strokeWidth={1.7} />
        {t("Trash", "ColDeleted")}
      </span>
      <span role="columnheader">{t("Trash", "ColLeft")}</span>
      <span role="columnheader">
        <span className="sr-only">{t("Trash", "ColActions")}</span>
      </span>
    </div>
  )
}
