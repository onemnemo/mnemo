import { AppIcon } from "@/components/icon/AppIcon"
import { tPlural } from "@/i18n/plural"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { formatSmart } from "@/lib/relative-date"
import { cn } from "@/lib/utils"
import { openMapInPeek } from "@/peek/store"

import { folderMeta } from "../folder-meta"
import type { FolderCardModel, MapCardModel } from "../shelf"
import type { LibraryActions } from "../useLibraryActions"
import { DROP_ATTRIBUTE, NO_DRAG_ATTRIBUTE, folderHandle, mapHandle, type useMapDrag } from "../useMapDrag"
import { LibraryContextMenu, LibraryMenuButton } from "./LibraryMenu"
import { DueBadge } from "./MapCard"
import { useFolderMenuEntries, useMapMenuEntries } from "./useLibraryMenuEntries"

const ROW_CLASS =
  "flex w-full items-center gap-3 rounded-xl bg-canvas px-3 py-2.5 text-left transition-shadow shadow-[0_0_0_1px_var(--line-soft)] hover:shadow-[0_0_0_1px_var(--line)]"

/**
 * The list view.
 *
 * Same subjects and same verbs as the grid, in a shape that trades the thumbnail for a scannable
 * column of names. The overflow lives at the end of the row rather than floating over art, which is
 * why it is always visible here and hover-only on a card.
 */
export function FolderRow({
  folder,
  actions,
  drag,
  onOpen,
}: {
  folder: FolderCardModel
  actions: LibraryActions
  drag: ReturnType<typeof useMapDrag>
  onOpen: (id: string) => void
}) {
  const t = useT()
  const language = useI18nStore((state) => state.language)
  const mm = (key: string, params?: Record<string, string | number>) => t("Mindmap", key, params)
  const entries = useFolderMenuEntries(folder, actions)
  const meta = folderMeta(t, language, folder)
  const handle = folderHandle(folder.id, folder.folder.name)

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
          className={ROW_CLASS}
        >
          <span className="grid size-[34px] shrink-0 place-items-center rounded-lg bg-canvas-sunken text-ink-icon">
            <AppIcon name="common/folder" size={17} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium text-ink">{folder.folder.name}</span>
            <span className="mt-0.5 block truncate text-[11.5px] text-ink-3">{meta}</span>
          </span>
          {/* Space held for the menu, which is positioned over it. Without the gap the name could run
              under the button on a narrow window. */}
          <span className="size-7 shrink-0" />
        </button>

        <div className="absolute right-3 top-1/2 -translate-y-1/2" {...{ [NO_DRAG_ATTRIBUTE]: "" }}>
          <LibraryMenuButton label={mm("FolderActions")} entries={entries} className={MENU_CLASS} />
        </div>
      </div>
    </LibraryContextMenu>
  )
}

export function MapRow({
  map,
  due,
  actions,
  drag,
  onOpen,
}: {
  map: MapCardModel
  due: number
  actions: LibraryActions
  drag: ReturnType<typeof useMapDrag>
  onOpen: (id: string) => void
}) {
  const t = useT()
  const language = useI18nStore((state) => state.language)
  const mm = (key: string, params?: Record<string, string | number>) => t("Mindmap", key, params)
  const entries = useMapMenuEntries(map, actions)
  const nodes = tPlural(t, "Mindmap", { one: "NodeCountOne", many: "NodeCountMany" }, map.nodeCount)
  const handle = mapHandle(map.id, map.title || mm("UntitledMap"))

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
          className={ROW_CLASS}
        >
          <span className="grid size-[34px] shrink-0 place-items-center rounded-lg bg-canvas-sunken text-ink-icon">
            <AppIcon name="common/sitemap" size={17} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium text-ink">{map.title || mm("UntitledMap")}</span>
            <span className="mt-0.5 block truncate text-[11.5px] text-ink-3" title={nodes}>
              {formatSmart(map.modifiedAt, Date.now(), t, language)}
            </span>
          </span>
          {due > 0 ? <DueBadge due={due} className="shrink-0" /> : null}
          <span className="size-7 shrink-0" />
        </button>

        <div className="absolute right-3 top-1/2 -translate-y-1/2" {...{ [NO_DRAG_ATTRIBUTE]: "" }}>
          <LibraryMenuButton label={mm("MapActions")} entries={entries} className={MENU_CLASS} />
        </div>
      </div>
    </LibraryContextMenu>
  )
}

/** Always visible in a row: there is no thumbnail behind it to keep clean. */
const MENU_CLASS =
  "grid size-7 place-items-center rounded-md text-ink-3 transition-colors hover:bg-frame-active hover:text-ink"
