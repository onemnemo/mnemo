import { ModuleHomeSection } from "@/components/module-home/ModuleHomeSection"
import { MODULE_HOME_SECTION_LABEL } from "@/components/module-home/ModuleHomeToolbar"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { formatSmart } from "@/lib/relative-date"
import type { StyleTemplate } from "@/mindmap/model/document"
import { MindmapThumbnail } from "@/mindmap/page/MindmapThumbnail"
import { openMapInPeek } from "@/peek/store"

import type { MapCardModel } from "../shelf"
import type { LibraryActions } from "../useLibraryActions"
import { LibraryContextMenu } from "./LibraryMenu"
import { useMapMenuEntries } from "./useLibraryMenuEntries"

/**
 * The three most recently touched maps, wherever they are filed.
 *
 * Deliberately not folder-scoped: this is the row that gets you back to what you were doing, and a
 * map two folders down is exactly the one that is hard to find again by browsing.
 */
export function RecentStrip({
  maps,
  folderNames,
  templates,
  defaultTemplateId,
  actions,
  onOpen,
}: {
  maps: readonly MapCardModel[]
  folderNames: ReadonlyMap<string, string>
  templates: readonly StyleTemplate[]
  defaultTemplateId: string
  actions: LibraryActions
  onOpen: (id: string) => void
}) {
  const t = useT()
  const mm = (key: string, params?: Record<string, string | number>) => t("Mindmap", key, params)

  return (
    <ModuleHomeSection>
      <h2 className={MODULE_HOME_SECTION_LABEL}>{mm("JumpBackIn")}</h2>
      <div className="grid grid-cols-3 gap-3">
        {maps.map((map) => (
          <RecentTile
            key={map.id}
            map={map}
            folderName={folderNames.get(map.id)}
            templates={templates}
            defaultTemplateId={defaultTemplateId}
            actions={actions}
            onOpen={onOpen}
          />
        ))}
      </div>
    </ModuleHomeSection>
  )
}

/**
 * One recent map. No overflow button, since the tile is too small to carry one over its art, but
 * a right-click offers the same verbs the map's card does, so the strip is not a second-class copy.
 */
function RecentTile({
  map,
  folderName,
  templates,
  defaultTemplateId,
  actions,
  onOpen,
}: {
  map: MapCardModel
  folderName: string | undefined
  templates: readonly StyleTemplate[]
  defaultTemplateId: string
  actions: LibraryActions
  onOpen: (id: string) => void
}) {
  const t = useT()
  const language = useI18nStore((state) => state.language)
  const mm = (key: string, params?: Record<string, string | number>) => t("Mindmap", key, params)
  const entries = useMapMenuEntries(map, actions)
  const when = formatSmart(map.modifiedAt, Date.now(), t, language)

  return (
    <LibraryContextMenu entries={entries}>
      <button
        type="button"
        onClick={(event) => (event.altKey ? openMapInPeek(map.id) : onOpen(map.id))}
        className="flex items-center gap-3 rounded-xl bg-canvas p-2.5 text-left shadow-[0_0_0_1px_var(--line-soft)] transition-shadow hover:shadow-[0_0_0_1px_var(--line),0_2px_8px_-4px_oklch(0_0_0/0.12)]"
      >
        <div className="h-[54px] w-[72px] shrink-0 overflow-hidden rounded-lg [&_svg]:h-full">
          <MindmapThumbnail document={map.document} templates={templates} defaultTemplateId={defaultTemplateId} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-ink">{map.title || mm("UntitledMap")}</p>
          <p className="mt-0.5 truncate text-[11.5px] text-ink-3">
            {folderName ? mm("MapContextFormat", { 0: folderName, 1: when }) : when}
          </p>
        </div>
      </button>
    </LibraryContextMenu>
  )
}
