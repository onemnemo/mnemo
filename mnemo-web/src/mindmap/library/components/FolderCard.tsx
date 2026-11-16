import { useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { StyleTemplate } from "../../model/document"
import { folderMeta } from "../folder-meta"
import { MindmapThumbnail } from "../../page/MindmapThumbnail"
import { carriesMap, draggedMapId } from "../drag"
import type { FolderCardModel } from "../shelf"
import type { LibraryActions } from "../useLibraryActions"
import { LibraryContextMenu, LibraryMenuButton } from "./LibraryMenu"
import { useFolderMenuEntries } from "./useLibraryMenuEntries"

/** A folder card showing the newest map inside it. An empty folder shows the glyph. */
export function FolderCard({
  folder,
  templates,
  defaultTemplateId,
  actions,
  onOpen,
}: {
  folder: FolderCardModel
  templates: readonly StyleTemplate[]
  defaultTemplateId: string
  actions: LibraryActions
  onOpen: (id: string) => void
}) {
  const t = useT()
  const language = useI18nStore((state) => state.language)
  const mm = (key: string) => t("Mindmap", key)
  const [over, setOver] = useState(false)
  const entries = useFolderMenuEntries(folder, actions)

  const meta = folderMeta(t, language, folder)

  return (
    <LibraryContextMenu entries={entries}>
      <div
        className="group/card relative"
        onDragOver={(event) => {
          if (!carriesMap(event.dataTransfer)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = "move"
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault()
          setOver(false)
          const id = draggedMapId(event.dataTransfer)
          if (id) {
            void actions.fileMap(id, folder.id)
          }
        }}
      >
        <button
          type="button"
          onClick={() => onOpen(folder.id)}
          className={cn(
            "block w-full overflow-hidden rounded-xl bg-canvas text-left transition-shadow",
            over
              ? "shadow-[0_0_0_2px_var(--accent)]"
              : "shadow-[0_0_0_1px_var(--line-soft)] hover:shadow-[0_0_0_1px_var(--line),0_2px_8px_-4px_oklch(0_0_0/0.12)]",
          )}
        >
          <div className="relative">
            {folder.preview ? (
              <MindmapThumbnail
                document={folder.preview}
                templates={templates}
                defaultTemplateId={defaultTemplateId}
              />
            ) : (
              <div className="grid h-[132px] place-items-center bg-canvas-sunken">
                <AppIcon name="common/folder" size={26} className="text-ink-icon" />
              </div>
            )}
            {folder.preview ? (
              // A scrim under the glyph, because a thumbnail is arbitrary art and a bare icon over it
              // is only legible on the light maps.
              <div className="absolute left-2 top-2 grid size-7 place-items-center rounded-md bg-canvas/85 text-ink-2 backdrop-blur-sm">
                <AppIcon name="common/folder" size={15} />
              </div>
            ) : null}
          </div>
          <div className="px-3 py-2.5">
            <p className="truncate text-[13px] font-medium text-ink">{folder.folder.name}</p>
            <p className="mt-0.5 truncate text-[11.5px] text-ink-3">{meta}</p>
          </div>
        </button>

        <div className="absolute right-2 top-2">
          <LibraryMenuButton label={mm("FolderActions")} entries={entries} />
        </div>
      </div>
    </LibraryContextMenu>
  )
}
