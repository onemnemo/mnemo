import { AppIcon } from "@/components/icon/AppIcon"
import { PopoverClose } from "@/components/ui/popover"
import { Tooltip } from "@/components/ui/tooltip"
import { useT } from "@/i18n/useT"

export interface TidyButtonProps {
  onArrange: () => void
  canArrange: boolean
  /** Nodes Tidy up would move, or null while that is not known. */
  moves: number | null
  arranged: boolean
}

/** Lays the map out again under its arrangement. Quiet, and greyed out when nothing would move. */
export function TidyButton({ onArrange, canArrange, moves, arranged }: TidyButtonProps) {
  const t = useT()
  const off = arranged || !canArrange
  return (
    <Tooltip label={t("Mindmap", arranged ? "AlreadyArranged" : "LayoutTooltip")}>
      <span className="inline-flex">
        <PopoverClose asChild>
          <button
            type="button"
            // No arguments: the click would be read as the arrangement to use.
            onClick={() => onArrange()}
            disabled={off}
            className="inline-flex h-6 items-center gap-1.5 rounded-md pl-[7px] pr-1.5 text-[12px] font-medium text-ink-3 outline-none transition-colors hover:bg-frame-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-45"
          >
            <AppIcon name="wand-sparkles" size={13} />
            {t("Mindmap", "RadialTidyUp")}
            {!off && moves !== null && moves > 0 ? (
              <span className="inline-grid h-4 min-w-[18px] place-items-center rounded-[5px] bg-frame-hover px-1 text-[11px] tabular-nums text-ink-3">
                {moves}
              </span>
            ) : null}
          </button>
        </PopoverClose>
      </span>
    </Tooltip>
  )
}
