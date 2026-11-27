import type { KeyboardEvent } from "react"
import { DropdownMenu } from "radix-ui"

import { itemClass } from "@/components/ui/menu-styles"
import { useT } from "@/i18n/useT"

import { Segmented, type Segment } from "./panel/Segmented"

/**
 * A setting inside a menu: the label and a segmented switch on one row.
 *
 * The row is a menu item so the arrow keys reach it, and Left and Right change the pick from there
 * because Radix keeps focus on items rather than on the buttons inside them. Enter and Space do nothing. Choosing never closes
 * the menu, since the setting is for the format that gets picked next.
 */
export function ExportSegmentRow<T extends string | number>({
  label,
  segments,
  value,
  onPick,
}: {
  label: string
  segments: readonly Segment<T>[]
  value: T
  onPick: (value: T) => void
}) {
  const t = useT()
  const move = (step: number) => {
    const at = Math.max(0, segments.findIndex((segment) => segment.value === value))
    onPick(segments[(at + step + segments.length) % segments.length].value)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
    if (step === 0) {
      return
    }
    event.preventDefault()
    move(step)
  }

  return (
    <DropdownMenu.Item
      onSelect={(event) => event.preventDefault()}
      onKeyDown={onKeyDown}
      aria-label={t("Mindmap", "SettingValueFormat", { 0: label, 1: segments.find((segment) => segment.value === value)?.label ?? "" })}
      className={`${itemClass()} justify-between gap-3`}
    >
      <span>{label}</span>
      {/* Keeps focus on the row so Up and Down keep walking the menu after a click. */}
      <div onMouseDown={(event) => event.preventDefault()}>
        <Segmented
          compact
          label={label}
          value={value}
          onPick={onPick}
          className="text-[11.5px] font-medium"
          segments={segments}
        />
      </div>
    </DropdownMenu.Item>
  )
}
