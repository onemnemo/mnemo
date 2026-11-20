import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"

/** Replaces the filter row while rows are ticked: what is selected and what can be done to it. */
export function TrashSelectionBar({
  count,
  busy,
  onRestore,
  onPurge,
  onClear,
}: {
  count: number
  busy: boolean
  onRestore: () => void
  onPurge: () => void
  onClear: () => void
}) {
  const t = useT()

  return (
    <div
      role="group"
      aria-label={t("Trash", "SelectionLabel")}
      className="mt-6 flex min-h-10 animate-fade-in items-center gap-1"
    >
      <span className="mr-2.5 font-semibold tabular-nums">
        {tPlural(t, "Trash", { one: "SelectedOne", many: "SelectedMany" }, count)}
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={onRestore}
        icon={<AppIcon name="undo-2" size={15} strokeWidth={1.7} />}
      >
        {t("Trash", "Restore")}
      </Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={onPurge}>
        {t("Trash", "DeleteForever")}
      </Button>
      <span className="flex-1" />
      <IconButton icon="x" iconSize={16} label={t("Trash", "ClearSelection")} onClick={onClear} />
    </div>
  )
}
