import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { useT } from "@/i18n/useT"

/** Shown when a filter or the search hides every row. A null handler hides its button. */
export function NoResults({ onClearFilters, onClearSearch }: { onClearFilters: (() => void) | null; onClearSearch: (() => void) | null }) {
  const t = useT()
  return (
    <EmptyState
      title={t("NotesEditor", "DatabaseNoResults")}
      description={t("NotesEditor", "DatabaseNoResultsBody")}
      action={
        onClearFilters || onClearSearch ? (
          <div className="flex flex-wrap justify-center gap-2">
            {onClearFilters ? (
              <Button variant="outline" size="sm" onClick={onClearFilters}>
                {t("NotesEditor", "DatabaseClearFilters")}
              </Button>
            ) : null}
            {onClearSearch ? (
              <Button variant="outline" size="sm" onClick={onClearSearch}>
                {t("NotesEditor", "DatabaseClearSearch")}
              </Button>
            ) : null}
          </div>
        ) : undefined
      }
      className="gap-1.5 py-4 [&_h2]:text-[15px] [&_h2]:font-semibold"
    />
  )
}
