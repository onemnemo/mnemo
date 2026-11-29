import type { KeyboardEvent, PointerEvent as ReactPointerEvent, SyntheticEvent } from "react"

import type { WidgetInstanceDto, WidgetSizeDto } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { FOCUS } from "@/components/ui/interaction"
import { cn } from "@/lib/utils"

import { widgetName } from "../widgets/manifest"
import { findWidget } from "../widgets/registry"
import { sizesInOrder } from "./resize"
import { sizeLabel } from "./size-label"
import { TileContent } from "./TileContent"
import { useTileResize } from "./useTileResize"

interface WidgetTileProps {
  instance: WidgetInstanceDto
  isEditMode: boolean
  isDragging: boolean
  columnCount: number
  renderColumns: number
  onRemove: (instanceId: string) => void
  onResize: (instanceId: string, size: WidgetSizeDto) => void
  onConfigure: (instanceId: string) => void
  onTilePointerDown: (event: ReactPointerEvent, instanceId: string) => void
  onTileKeyDown: (event: KeyboardEvent<HTMLElement>, instanceId: string) => void
}

const REVEAL = "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"

const HIDE_WHILE_DRAGGING = "opacity-0 group-focus-within:opacity-0 group-hover:opacity-0"

// The whole tile is the drag handle and the controls stop their own presses.
export function WidgetTile({
  instance,
  isEditMode,
  isDragging,
  columnCount,
  renderColumns,
  onRemove,
  onResize,
  onConfigure,
  onTilePointerDown,
  onTileKeyDown,
}: WidgetTileProps) {
  const t = useT()
  const registration = findWidget(instance.widgetId)

  const sizes = registration?.manifest.supportedSizes ?? []
  const { resizing, preview, handleProps } = useTileResize({
    instanceId: instance.instanceId,
    size: instance.size,
    sizes,
    columnCount,
    onResize,
  })

  const sizeList = sizesInOrder(sizes).map(sizeLabel).join(", ")

  const name = registration && widgetName(t, registration.manifest)
  const stop = (event: SyntheticEvent) => event.stopPropagation()
  const hasChrome = isEditMode && registration !== undefined
  const frameless = registration?.manifest.frameless?.(instance.size, renderColumns) ?? false

  return (
    <div
      data-tile=""
      data-instance-id={instance.instanceId}
      // One tab stop per tile because the controls are tab stops already.
      role={isEditMode ? "listitem" : undefined}
      tabIndex={isEditMode ? 0 : undefined}
      aria-label={isEditMode ? name : undefined}
      aria-description={isEditMode ? t("Overview", "WidgetTileHint") : undefined}
      data-resizing={preview ? "" : undefined}
      className={cn(
        "group relative rounded-xl",
        isEditMode && FOCUS,
        isEditMode && (isDragging ? "cursor-grabbing" : "cursor-grab"),
        !preview && "transition-[width,height,left] duration-[var(--duration-slow)] ease-[cubic-bezier(0.215,0.61,0.355,1)]",
      )}
      style={{ width: preview ? preview.width : "100%", height: preview ? preview.height : "100%", left: preview ? preview.shiftX : 0 }}
      onPointerDown={isEditMode ? (event) => onTilePointerDown(event, instance.instanceId) : undefined}
      onKeyDown={isEditMode ? (event) => onTileKeyDown(event, instance.instanceId) : undefined}
    >
      <div
        className={cn(
          "relative h-full w-full overflow-hidden rounded-xl transition-shadow",
          !frameless && "bg-frame",
          isDragging && "shadow-raised",
          "duration-[var(--duration-normal)]",
        )}
      >
        {/* Inert while arranging so inner links and tab stops are skipped. */}
        <div className="h-full w-full" inert={isEditMode}>
          <TileContent instance={instance} renderColumns={renderColumns} />
        </div>

        {isEditMode && !isDragging && (
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-0 rounded-xl transition-shadow",
              resizing
                ? "shadow-[inset_0_0_0_1.5px_var(--ink-3)]"
                : "shadow-[inset_0_0_0_1px_var(--line)] group-hover:shadow-[inset_0_0_0_1.5px_var(--ink-4)]",
              "duration-[var(--duration-fast)]",
            )}
          />
        )}
      </div>

      {isEditMode && (
        <button
          type="button"
          onPointerDown={stop}
          onClick={() => onRemove(instance.instanceId)}
          aria-label={t("Overview", "RemoveWidget")}
          title={t("Overview", "RemoveWidget")}
          className={cn(
            "absolute -left-2 -top-2 z-10 grid size-5 place-items-center rounded-full",
            "bg-ink-3 text-canvas shadow-[0_0_0_2px_var(--canvas)] transition-[opacity,background-color] hover:bg-ink",
            FOCUS,
            REVEAL,
            isDragging && HIDE_WHILE_DRAGGING,
            "duration-[var(--duration-fast)]",
          )}
        >
          <AppIcon name="minus" size={13} strokeWidth={2.2} />
        </button>
      )}

      {hasChrome && (
        <button
          type="button"
          onPointerDown={stop}
          onClick={() => onConfigure(instance.instanceId)}
          aria-label={t("Overview", "ConfigureWidget")}
          title={t("Overview", "ConfigureWidget")}
          className={cn(
            "absolute right-2 top-2 z-10 grid size-[26px] place-items-center rounded-[7px]",
            "bg-surface-float text-ink-3 shadow-[0_0_0_1px_var(--line)] transition-[opacity,color] hover:text-ink",
            FOCUS,
            REVEAL,
            isDragging && HIDE_WHILE_DRAGGING,
            "duration-[var(--duration-fast)]",
          )}
        >
          <AppIcon name="settings-2" size={15} strokeWidth={1.7} />
        </button>
      )}

      {hasChrome && sizes.length > 1 && (
        <button
          type="button"
          {...handleProps}
          aria-label={t("Overview", "ResizeWidget")}
          aria-description={t("Overview", "ResizeWidgetHint")}
          title={t("Overview", "ResizeTooltipFormat", { 0: sizeList })}
          className={cn(
            "absolute -bottom-1 -right-1 z-10 size-[26px] cursor-nwse-resize touch-none transition-opacity",
            "after:absolute after:bottom-px after:right-px after:size-[13px] after:rounded-br-[13px] after:border-b-[3px] after:border-r-[3px] after:border-ink-3 hover:after:border-ink",
            FOCUS,
            resizing ? "opacity-100" : REVEAL,
            isDragging && HIDE_WHILE_DRAGGING,
            "duration-[var(--duration-fast)]",
          )}
        />
      )}

      {preview && (
        <div aria-hidden="true" className="pointer-events-none absolute left-0 top-0 z-20">
          {preview.guides.map((guide) => (
            <div
              key={`${guide.width}x${guide.height}`}
              className={cn(
                "absolute rounded-xl border-[1.5px] border-dashed",
                guide.picked ? "border-accent bg-accent/10" : "border-ink-3/60",
              )}
              style={{ left: guide.x - preview.shiftX, top: 0, width: guide.width, height: guide.height }}
            >
              <span
                className={cn(
                  "absolute bottom-1.5 right-2 text-[11px] font-medium tabular-nums",
                  guide.picked ? "text-accent-ink" : "text-ink-3",
                )}
              >
                {sizeLabel(guide.size)}
              </span>
            </div>
          ))}
          <span
            className="absolute rounded-full bg-ink px-2 py-0.5 text-[11px] font-medium tabular-nums text-canvas shadow-pop"
            style={{ left: preview.pointerX - preview.shiftX + 14, top: preview.pointerY + 14 }}
          >
            {sizeLabel(preview.picked)}
          </span>
        </div>
      )}
    </div>
  )
}
