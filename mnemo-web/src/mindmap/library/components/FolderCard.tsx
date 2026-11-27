import { AppIcon } from "@/components/icon/AppIcon"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import type { MindmapDocument, StyleTemplate } from "@/mindmap/model/document"
import { MindmapThumbnail } from "@/mindmap/page/MindmapThumbnail"

import type { FolderCardModel } from "../shelf"
import type { LibraryActions } from "../useLibraryActions"
import { DROP_ATTRIBUTE, NO_DRAG_ATTRIBUTE, folderHandle, type useMapDrag } from "../useMapDrag"
import { LibraryContextMenu, LibraryMenuButton } from "./LibraryMenu"
import { useFolderMenuEntries } from "./useLibraryMenuEntries"

/** A folder card drawn as an album of the newest maps inside it. An empty folder shows four empty slots. */
export function FolderCard({
  folder,
  templates,
  defaultTemplateId,
  actions,
  drag,
  onOpen,
}: {
  folder: FolderCardModel
  templates: readonly StyleTemplate[]
  defaultTemplateId: string
  actions: LibraryActions
  drag: ReturnType<typeof useMapDrag>
  onOpen: (id: string) => void
}) {
  const t = useT()
  const mm = (key: string) => t("Mindmap", key)
  const entries = useFolderMenuEntries(folder, actions)
  const handle = folderHandle(folder.id, folder.folder.name)

  const count = tPlural(t, "Mindmap", { one: "MapsCountOne", many: "MapsCountMany" }, folder.mapCount)

  return (
    <LibraryContextMenu entries={entries}>
      <div
        className={cn("group/card relative", drag.sourceKey === handle.key && "opacity-40")}
        {...{ [DROP_ATTRIBUTE]: folder.id }}
        onPointerDown={(event) => drag.press(event, handle)}
      >
        <button
          type="button"
          onClick={() => {
            if (!drag.suppressClick(handle.key)) onOpen(folder.id)
          }}
          className="block w-full overflow-hidden rounded-xl bg-canvas text-left shadow-[0_0_0_1px_var(--line-soft)] transition-shadow hover:shadow-[0_0_0_1px_var(--line),0_2px_8px_-4px_oklch(0_0_0/0.12)]"
        >
          <FolderAlbum previews={folder.previews} templates={templates} defaultTemplateId={defaultTemplateId} />
          <div className="flex items-center gap-2 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-ink">{folder.folder.name}</p>
              <p className="mt-0.5 truncate text-[11.5px] text-ink-3">{count}</p>
            </div>
            <AppIcon name="common/folder" size={14} className="shrink-0 text-ink-icon" />
          </div>
        </button>

        <div className="absolute right-2 top-2" {...{ [NO_DRAG_ATTRIBUTE]: "" }}>
          <LibraryMenuButton label={mm("FolderActions")} entries={entries} />
        </div>
      </div>
    </LibraryContextMenu>
  )
}

const SLOTS = [0, 1, 2, 3]

/** Up to four of the newest maps in a 2 by 2 album. Slots with no map are drawn as faint dashed outlines. */
function FolderAlbum({
  previews,
  templates,
  defaultTemplateId,
}: {
  previews: readonly MindmapDocument[]
  templates: readonly StyleTemplate[]
  defaultTemplateId: string
}) {
  return (
    <div
      data-folder-stack={previews.length}
      className="grid h-[132px] grid-cols-2 grid-rows-2 gap-1.5 overflow-hidden bg-canvas-sunken p-3"
    >
      {SLOTS.map((slot) => {
        const document = previews[slot]
        return document ? (
          <div
            key={document.id}
            className="min-h-0 overflow-hidden rounded-md shadow-[0_0_0_1px_var(--line)] [&>div]:h-full [&>svg]:h-full"
          >
            <MindmapThumbnail document={document} templates={templates} defaultTemplateId={defaultTemplateId} />
          </div>
        ) : (
          <div key={slot} data-album-empty className="rounded-md border border-dashed border-line-soft" />
        )
      })}
    </div>
  )
}
