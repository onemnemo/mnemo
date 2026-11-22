import { AppIcon } from "@/components/icon/AppIcon"
import { tPlural } from "@/i18n/plural"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { formatSmart } from "@/lib/relative-date"
import { cn } from "@/lib/utils"
import { openMapInPeek } from "@/peek/store"

import type { StyleTemplate } from "../../model/document"
import { MindmapThumbnail } from "../../page/MindmapThumbnail"
import type { MapCardModel } from "../shelf"
import type { LibraryActions } from "../useLibraryActions"
import { NO_DRAG_ATTRIBUTE, mapHandle, type useMapDrag } from "../useMapDrag"
import { LibraryContextMenu, LibraryMenuButton } from "./LibraryMenu"
import { useMapMenuEntries } from "./useLibraryMenuEntries"

/**
 * One map in the gallery, drawn as itself.
 *
 * Draggable onto a folder card, row or crumb. A press that stays put still opens the map.
 */
export function MapCard({
  map,
  templates,
  defaultTemplateId,
  due,
  actions,
  drag,
  onOpen,
}: {
  map: MapCardModel
  templates: readonly StyleTemplate[]
  defaultTemplateId: string
  due: number
  actions: LibraryActions
  drag: ReturnType<typeof useMapDrag>
  onOpen: (id: string) => void
}) {
  const t = useT()
  const language = useI18nStore((state) => state.language)
  const mm = (key: string, params?: Record<string, string | number>) => t("Mindmap", key, params)
  const title = map.title || mm("UntitledMap")
  const handle = mapHandle(map.id, title)
  const entries = useMapMenuEntries(map, actions)
  const nodes = tPlural(t, "Mindmap", { one: "NodeCountOne", many: "NodeCountMany" }, map.nodeCount)

  return (
    <LibraryContextMenu entries={entries}>
      <div
        className={cn("group/card relative", drag.sourceKey === handle.key && "opacity-40")}
        onPointerDown={(event) => drag.press(event, handle)}
      >
        <button
          type="button"
          onClick={(event) => {
            if (drag.suppressClick(handle.key)) return
            if (event.altKey) openMapInPeek(map.id)
            else onOpen(map.id)
          }}
          className="block w-full overflow-hidden rounded-xl bg-canvas text-left shadow-[0_0_0_1px_var(--line-soft)] transition-shadow hover:shadow-[0_0_0_1px_var(--line),0_2px_8px_-4px_oklch(0_0_0/0.12)]"
        >
          <div className="relative">
            <MindmapThumbnail document={map.document} templates={templates} defaultTemplateId={defaultTemplateId} />
            {due > 0 ? <DueBadge due={due} className="absolute left-2 top-2" /> : null}
          </div>
          <div className="flex items-baseline gap-2 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-ink">{title}</p>
              <p className="mt-0.5 truncate text-[11.5px] text-ink-3" title={nodes}>
                {formatSmart(map.modifiedAt, Date.now(), t, language)}
              </p>
            </div>
          </div>
        </button>

        <div className="absolute right-2 top-2" {...{ [NO_DRAG_ATTRIBUTE]: "" }}>
          <LibraryMenuButton label={mm("MapActions")} entries={entries} />
        </div>
      </div>
    </LibraryContextMenu>
  )
}

/** Cards waiting in the decks a map links to, which is the one number worth pulling in from study. */
export function DueBadge({ due, className }: { due: number; className?: string }) {
  const t = useT()

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full bg-state-due-wash px-2 py-0.5 text-[11px] font-medium text-state-due",
        className,
      )}
    >
      <AppIcon name="sidebar/flashcard" size={10} />
      {t("Mindmap", "DueCountFormat", { 0: due })}
    </span>
  )
}
