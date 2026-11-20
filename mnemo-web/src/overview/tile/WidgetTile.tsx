import type { KeyboardEvent, PointerEvent as ReactPointerEvent, SyntheticEvent } from "react"

import type { WidgetInstanceDto, WidgetSizeDto } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { FOCUS } from "@/components/ui/interaction"
import { cn } from "@/lib/utils"

import { findWidget } from "../widgets/registry"
import { sizesInOrder } from "./resize"
import { sizeLabel } from "./size-label"
import { TileContent } from "./TileContent"
import { useTileResize } from "./useTileResize"

interface WidgetTileProps {
  instance: WidgetInstanceDto
  isEditMode: boolean
  /** This tile is the one under the pointer, so it is raised and its chrome is suppressed. */
  isDragging: boolean
  /** The columns the board is laid out in, which the resize gesture snaps against. */
  columnCount: number
  /** The width the widget composes for, which the one-column grid widens. */
  renderColumns: number
  onRemove: (instanceId: string) => void
  onResize: (instanceId: string, size: WidgetSizeDto) => void
  /** Called when a resize is finished, so it can be said once rather than on every snap. */
  onResizeCommit?: (instanceId: string, size: WidgetSizeDto) => void
  onConfigure: (instanceId: string) => void
  onTilePointerDown: (event: ReactPointerEvent, instanceId: string) => void
  onTileKeyDown: (event: KeyboardEvent<HTMLElement>, instanceId: string) => void
}

/** Shown on hover and while focus is inside the tile. */
const REVEAL = "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"

/** A tile in flight is chrome nobody can hit and something to read while aiming. */
const HIDE_WHILE_DRAGGING = "opacity-0 group-focus-within:opacity-0 group-hover:opacity-0"

/**
 * The frame around a widget, and everything edit mode adds to it.
 *
 * Chrome is hover-only and lives on one tile at a time: a minus at the top left removes, a gear at
 * the top right opens settings and a corner at the bottom right resizes. Stamping controls onto
 * every tile at once would make editing feel like filling in a form, so the resting board in edit
 * mode looks very nearly like the board you were just reading.
 *
 * The whole tile is the drag handle, which is why there is no grip: a 16px grip is not a target
 * anyone hits, and the controls that must not start a drag stop the press themselves.
 */
export function WidgetTile({
  instance,
  isEditMode,
  isDragging,
  columnCount,
  renderColumns,
  onRemove,
  onResize,
  onResizeCommit,
  onConfigure,
  onTilePointerDown,
  onTileKeyDown,
}: WidgetTileProps) {
  const t = useT()
  const registration = findWidget(instance.widgetId)

  // An unavailable widget offers no spans: there is no manifest saying which ones it has, and its
  // stored size has to round-trip untouched.
  const sizes = registration?.manifest.supportedSizes ?? []
  const { resizing, preview, handleProps } = useTileResize({
    instanceId: instance.instanceId,
    size: instance.size,
    sizes,
    columnCount,
    onResize,
    onCommit: onResizeCommit,
  })

  const sizeList = sizesInOrder(sizes).map(sizeLabel).join(", ")

  const name = registration ? t(registration.manifest.ns, registration.manifest.displayNameKey ?? "Title") : instance.widgetId
  const stop = (event: SyntheticEvent) => event.stopPropagation()
  const hasChrome = isEditMode && registration !== undefined
  const frameless = registration?.manifest.frameless?.(instance.size, renderColumns) ?? false

  return (
    <div
      data-tile=""
      data-instance-id={instance.instanceId}
      // Plain tab stops, one per tile, rather than a roving index: the controls on a tile are
      // tab stops already, so the board is walked tile by tile in the same way.
      role={isEditMode ? "listitem" : undefined}
      tabIndex={isEditMode ? 0 : undefined}
      aria-label={isEditMode ? name : undefined}
      aria-description={isEditMode ? t("Overview", "WidgetTileHint") : undefined}
      data-resizing={preview ? "" : undefined}
      className={cn(
        "group relative rounded-xl",
        isEditMode && FOCUS,
        isEditMode && (isDragging ? "cursor-grabbing" : "cursor-grab"),
        // On release the box eases from where the pointer left it to the size it picked. The
        // duration is the app's own, so reduced motion turns it off.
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
          // Lifted while it is held, so the gesture reads as carrying the widget rather than as
          // sliding it. At rest the tile is a plain fill; the hairline appears only while
          // customizing, and is what says every tile is manipulable before anything is hovered.
          isDragging && "shadow-raised",
        )}
        style={{ transitionDuration: "var(--duration-normal)" }}
      >
        {/* Inert while arranging: a tile you are dragging should not also be following its own
            links, and `inert` takes the content out of the tab order too. */}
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
            )}
            style={{ transitionDuration: "var(--duration-fast)" }}
          />
        )}
      </div>

      {/* Outside the clipped card so the badges sit on the corners instead of inside them. The
          remove button renders outside edit mode too when the widget is missing: a tile whose
          widget no longer exists would otherwise be unremovable without entering edit mode to
          arrange something that cannot be shown. */}
      {(isEditMode || registration === undefined) && (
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
            isEditMode ? REVEAL : "opacity-100",
            isDragging && HIDE_WHILE_DRAGGING,
          )}
          style={{ transitionDuration: "var(--duration-fast)" }}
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
          )}
          style={{ transitionDuration: "var(--duration-fast)" }}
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
          )}
          style={{ transitionDuration: "var(--duration-fast)" }}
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
