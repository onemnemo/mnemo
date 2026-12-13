import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

const ZONE = "flex items-center rounded-md text-[13.5px] font-medium transition-colors duration-[var(--duration-fast)]"

export function ImportZone({ over }: { over: boolean }) {
  const t = useT()
  return (
    <div
      data-drop-zone="import"
      className={cn(
        ZONE,
        "h-12 justify-center gap-2 border border-dashed px-2.5",
        over
          ? "border-accent bg-[color-mix(in_oklab,var(--accent)_14%,transparent)] text-accent-ink"
          : "border-[color-mix(in_oklab,var(--ink)_18%,transparent)] text-ink-3",
      )}
    >
      <AppIcon name="sidebar/import" size={18} />
      <span className="truncate">{over ? t("Library", "ReleaseToImport") : t("Common", "TransferDropToImport")}</span>
    </div>
  )
}

export function TrashZone({ over }: { over: boolean }) {
  const t = useT()
  return (
    <div
      data-drop-zone="trash"
      className={cn(
        ZONE,
        "h-[38px] gap-2.5 px-2.5",
        over
          ? "bg-danger-wash text-danger-ink shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--danger)_45%,transparent)]"
          : "bg-frame-hover text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]",
      )}
    >
      <AppIcon name="sidebar/trash" size={18} />
      <span className="truncate">{t("Library", over ? "ReleaseToTrash" : "MoveToTrash")}</span>
    </div>
  )
}
