import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

/** The search box. Escape clears it, and blurs it once it is already empty. */
export function TrashSearch({
  query,
  onQueryChange,
  className,
}: {
  query: string
  onQueryChange: (next: string) => void
  className?: string
}) {
  const t = useT()

  return (
    <label
      className={cn(
        "flex h-8 w-[220px] items-center gap-2 rounded-lg bg-frame-hover px-2.5 text-ink-3 focus-within:shadow-[inset_0_0_0_1.5px_var(--accent)]",
        className,
      )}
    >
      <AppIcon name="search" size={15} strokeWidth={1.7} className="shrink-0" />
      <input
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return
          if (query) {
            event.stopPropagation()
            onQueryChange("")
          } else event.currentTarget.blur()
        }}
        placeholder={t("Trash", "SearchPlaceholder")}
        aria-label={t("Trash", "SearchPlaceholder")}
        className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3"
      />
    </label>
  )
}
