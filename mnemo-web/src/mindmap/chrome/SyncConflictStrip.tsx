import { ConflictChoices } from "@/components/ui/conflict-choices"
import { useT } from "@/i18n/useT"

export type SyncConflictChoice = "other" | "keep"

export interface SyncConflictStripProps {
  /** The text the other device wrote. The node shows the version that was kept. */
  other: string
  onChoose: (choice: SyncConflictChoice) => void
}

/** Shows the other device's text on top of the selection bar with a choice between the two. */
export function SyncConflictStrip({ other, onChoose }: SyncConflictStripProps) {
  const t = useT()
  return (
    <div
      role="group"
      aria-label={t("Mindmap", "SyncConflictMark")}
      className="pointer-events-auto mb-1.5 flex max-w-[320px] flex-col gap-1.5 rounded-lg border border-l-2 border-line border-l-tone-amber bg-canvas py-1.5 pr-2 pl-3 text-[12px] text-ink-3"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <span>{t("Mindmap", "SyncConflictLabel")}</span>
      <span className="line-clamp-3 break-words text-ink-2">{other}</span>
      <ConflictChoices useOther={t("Mindmap", "SyncConflictUseOther")} keep={t("Mindmap", "SyncConflictKeep")} onChoose={onChoose} />
    </div>
  )
}
