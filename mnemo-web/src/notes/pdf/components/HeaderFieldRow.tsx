import { IconButton } from "@/components/ui/icon-button"
import { Segmented } from "@/components/ui/segmented"

import { HEADER_POSITIONS, MAX_HEADER_TEXT, type HeaderField, type HeaderPosition } from "../options"

export function HeaderFieldRow({
  field,
  taken,
  labels,
  onChange,
  onRemove,
}: {
  field: HeaderField
  /** Positions the other rows already use. */
  taken: HeaderPosition[]
  labels: Record<"text" | "placeholder" | "position" | "remove" | "left" | "center" | "right", string>
  onChange: (patch: Partial<HeaderField>) => void
  onRemove: () => void
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1">
        <input
          value={field.text}
          onChange={(event) => onChange({ text: event.target.value })}
          maxLength={MAX_HEADER_TEXT}
          aria-label={labels.text}
          placeholder={labels.placeholder}
          spellCheck={false}
          className="h-8 min-w-0 flex-1 rounded-lg bg-transparent px-2.5 text-[13px] text-ink shadow-[0_0_0_1px_var(--line)] outline-none placeholder:text-ink-3 focus:shadow-[0_0_0_1.5px_var(--solid)]"
        />
        <IconButton icon="common/x" iconSize={14} label={labels.remove} onClick={onRemove} />
      </div>
      <Segmented
        className="h-7"
        label={labels.position}
        value={field.position}
        onChange={(position) => onChange({ position })}
        options={HEADER_POSITIONS.map((position) => ({
          value: position,
          label: labels[position],
          disabled: taken.includes(position),
        }))}
      />
    </div>
  )
}
