import { useEffect, useMemo, useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { IconButton } from "@/components/ui/icon-button"
import { Segmented } from "@/components/ui/segmented"
import { Skeleton } from "@/components/ui/skeleton"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { useMindmap, useMindmapTemplates, type MindmapTemplates } from "@/mindmap/api"
import { ZOOM_STEP } from "@/mindmap/canvas/camera"
import { ImageSlotMap } from "@/mindmap/canvas/image-slots"
import { MindmapCanvas } from "@/mindmap/canvas/MindmapCanvas"
import type { CanvasRuntime } from "@/mindmap/canvas/runtime"
import type { Scene } from "@/mindmap/model/scene"
import { buildOutline, type Outline } from "@/mindmap/outline/build-outline"
import { sceneMeasurers } from "@/mindmap/scene/measurers"
import { projectScene } from "@/mindmap/scene/project"
import { useFontEpoch } from "@/mindmap/scene/useFontEpoch"
import { useMindmapRefs } from "@/mindmap/scene/useRefs"

import { closePeekForItem } from "../store"
import { useMapPeekView, type MapPeekView } from "./map-view"

const EMPTY_TEMPLATES: MindmapTemplates = { defaultId: "", templates: [], builtInIds: [] }

/** A map in the peek, read only: the real canvas to look around in, or its topics as a list. */
export function MapPeek({ mapId }: { mapId: string }) {
  const t = useT()
  const map = useMindmap(mapId)
  const templates = useMindmapTemplates()
  const refs = useMindmapRefs(map.data)
  const fontEpoch = useFontEpoch()
  const [view, setView] = useMapPeekView()

  const gone = map.error !== null && "status" in map.error && map.error.status === 404
  useEffect(() => {
    if (gone) closePeekForItem("map", mapId)
  }, [gone, mapId])

  const styling = templates.isPending ? null : (templates.data ?? EMPTY_TEMPLATES)
  const scene = useMemo(() => {
    if (!map.data || !styling || fontEpoch === 0) return null
    return projectScene(map.data, {
      templates: styling.templates,
      defaultTemplateId: styling.defaultId,
      measurers: sceneMeasurers(fontEpoch),
      refs,
    })
  }, [map.data, styling, refs, fontEpoch])

  const outline = useMemo(() => (map.data ? buildOutline(map.data, scene, refs) : null), [map.data, scene, refs])

  if (map.isError && !gone) {
    return (
      <EmptyState
        className="mt-10"
        icon="common/triangle-alert"
        title={t("App", "PeekMapFailedTitle")}
        description={t("App", "PeekMapFailedDescription")}
        action={
          <Button size="sm" variant="outline" onClick={() => void map.refetch()}>
            {t("Notes", "Retry")}
          </Button>
        }
      />
    )
  }

  const title = outline?.title.trim() || t("Mindmap", "UntitledMap")

  return (
    <div className="flex flex-1 flex-col">
      <div className="peek-map-head">
        <span className="peek-map-icon">
          <AppIcon name={outline?.icon ?? "common/sitemap"} size={28} />
        </span>
        <h1 className="peek-pagehead-title">{title}</h1>
        {outline ? (
          <p className="peek-map-meta">{tPlural(t, "App", { one: "PeekTopicsOne", many: "PeekTopicsMany" }, outline.count)}</p>
        ) : (
          <Skeleton className="mt-2 h-4 w-20" />
        )}
        <Segmented<MapPeekView>
          className="mt-4 w-fit"
          label={t("App", "PeekMapView")}
          value={view}
          onChange={setView}
          options={[
            { value: "map", label: t("App", "PeekViewMap") },
            { value: "outline", label: t("App", "PeekViewOutline") },
          ]}
        />
      </div>

      {view === "map" ? (
        <MapView mapId={mapId} scene={scene} />
      ) : (
        <OutlineView outline={outline} />
      )}
    </div>
  )
}

function MapView({ mapId, scene }: { mapId: string; scene: Scene | null }) {
  const t = useT()
  const runtime = useRef<CanvasRuntime | null>(null)
  const [zoom, setZoom] = useState(1)

  return (
    <div className="peek-map-stage" data-peek-map>
      {scene ? (
        <ImageSlotMap.Provider value={mapId}>
          <div className="absolute inset-0">
            <MindmapCanvas scene={scene} runtimeRef={runtime} readOnly onCameraSettled={(next) => setZoom(next.zoom)} />
          </div>
        </ImageSlotMap.Provider>
      ) : (
        <Skeleton className="absolute inset-4" />
      )}
      <div role="group" aria-label={t("Mindmap", "ZoomBarLabel")} className="peek-map-zoom">
        <IconButton icon="minus" label={t("Mindmap", "ZoomOut")} onClick={() => runtime.current?.zoomBy(1 / ZOOM_STEP)} />
        <span className="peek-map-zoom-value">{`${Math.round(zoom * 100)}%`}</span>
        <IconButton icon="plus" label={t("Mindmap", "ZoomIn")} onClick={() => runtime.current?.zoomBy(ZOOM_STEP)} />
        <IconButton icon="maximize" label={t("Mindmap", "FitToScreenTooltip")} onClick={() => runtime.current?.fit()} />
      </div>
    </div>
  )
}

function OutlineView({ outline }: { outline: Outline | null }) {
  const t = useT()
  if (!outline) {
    return (
      <div className="peek-map-outline">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="mt-3 h-4 w-1/2" />
        <Skeleton className="mt-3 h-4 w-3/5" />
      </div>
    )
  }
  if (outline.topics.length === 0) {
    return <p className="peek-map-outline text-ink-3">{t("App", "PeekOutlineEmpty")}</p>
  }
  return (
    <ul className="peek-map-outline">
      {outline.topics.map((topic) => (
        <li
          key={topic.id}
          className="peek-map-topic"
          data-top={topic.depth === 0 ? "" : undefined}
          style={{ paddingLeft: `${Math.min(topic.depth, 8) * 22}px` }}
        >
          <span className="peek-map-dot" style={{ background: topic.color ?? "var(--ink-3)" }} />
          {topic.icon ? <AppIcon name={topic.icon} size={14} className="shrink-0 self-center text-ink-icon" /> : null}
          <span className="peek-map-topic-title">{topic.title}</span>
          {topic.note ? <span className="peek-map-topic-note">{topic.note}</span> : null}
        </li>
      ))}
    </ul>
  )
}
