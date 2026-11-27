import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { InfoTip } from "@/components/ui/info-tip"
import { SearchField } from "@/components/ui/search-field"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"

import { KeepArt } from "./TrashArt"

/** The title with its keep-time tip, and the one action that applies to the whole trash. */
export function TrashHeader({
  keepDays,
  query,
  onQueryChange,
  hasEntries,
  onEmpty,
  emptyDisabled,
}: {
  keepDays: number
  query: string
  onQueryChange: (next: string) => void
  /** False when the trash holds nothing, which has no use for the search or the button. */
  hasEntries: boolean
  onEmpty: () => void
  emptyDisabled: boolean
}) {
  const t = useT()

  return (
    <div className="flex items-end gap-2.5 @max-[760px]:gap-2">
      <h1 className="m-0 mb-1 text-[40px] font-bold leading-[1.2] tracking-[-0.022em] text-ink">
        {t("Trash", "Title")}
      </h1>
      <InfoTip
        label={t("Trash", "TipLabel")}
        title={tPlural(t, "Trash", "TipTitle", keepDays)}
        art={<KeepArt days={keepDays} />}
        className="mb-[16px]"
      >
        {t("Trash", "TipBody")}
      </InfoTip>
      <span className="flex-1" />
      {hasEntries ? (
        <>
          <SearchField
            value={query}
            onChange={onQueryChange}
            placeholder={t("Trash", "SearchPlaceholder")}
            clearOnEscape
            className="min-w-0 max-w-[220px] flex-1"
          />
          <Button
            variant="ghost"
            disabled={emptyDisabled}
            onClick={onEmpty}
            icon={<AppIcon name="trash-2" size={16} strokeWidth={1.7} />}
          >
            {t("Trash", "EmptyTrash")}
          </Button>
        </>
      ) : null}
    </div>
  )
}
