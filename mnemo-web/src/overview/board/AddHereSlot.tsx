import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"

import type { HintCell } from "../layout/hints"
import { placementStyle } from "../layout/metrics"

export function AddHereSlot({ cell, onAdd }: { cell: HintCell; onAdd: () => void }) {
  const t = useT()

  return (
    <button
      type="button"
      data-add-slot=""
      onClick={onAdd}
      className="absolute flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line text-ink-3 transition-colors duration-[var(--duration-fast)] hover:border-ink-3/50 hover:bg-frame-hover hover:text-ink-2"
      style={placementStyle({ ...cell, columnSpan: 1, rowSpan: 1 })}
    >
      <AppIcon name="plus" size={16} strokeWidth={1.8} />
      <span className="text-[11.5px]">{t("Overview", "AddWidget")}</span>
    </button>
  )
}
