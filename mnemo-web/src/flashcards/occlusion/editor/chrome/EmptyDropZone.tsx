import { useState, type DragEvent } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Keycap } from "@/components/ui/keycap"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

/** Where an image goes before there is one: dropped, picked or pasted. */
export function EmptyDropZone({
  onChoose,
  onDragOver,
  onDrop,
}: {
  onChoose: () => void
  onDragOver: (event: DragEvent) => void
  onDrop: (event: DragEvent) => void
}) {
  const t = useT()
  const [over, setOver] = useState(false)

  return (
    <div
      data-testid="occlusion-drop-zone"
      onDragOver={(event) => {
        onDragOver(event)
        setOver(true)
      }}
      // Crossing from the zone onto one of its own children is not leaving it.
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(event) => {
        setOver(false)
        onDrop(event)
      }}
      className={cn(
        "absolute inset-3 grid place-items-center rounded-[10px] border border-dashed transition-colors duration-[var(--duration-fast)]",
        over ? "border-accent bg-accent-wash" : "border-ink-4",
      )}
    >
      <div className="flex flex-col items-center gap-3">
        <span className="grid size-12 place-items-center rounded-xl bg-surface-float text-ink-2 shadow-[0_0_0_1px_var(--line)]">
          <AppIcon name="image-plus" size={22} strokeWidth={1.6} />
        </span>
        <p className="m-0 text-[15px] font-[650] text-ink">{t("Flashcards", "OcclusionEmptyTitle")}</p>
        <div className="flex items-center gap-2.5 text-[13.5px] text-ink-3">
          <Button variant="outline" size="sm" onClick={onChoose}>
            {t("Flashcards", "OcclusionChooseImage")}
          </Button>
          {t("Flashcards", "OcclusionPasteHint")}
          <Keycap chord="Primary+V" />
        </div>
      </div>
    </div>
  )
}
