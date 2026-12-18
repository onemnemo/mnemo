import { IconButton } from "@/components/ui/icon-button"
import { Segmented } from "@/components/ui/segmented"
import { TextField } from "@/components/ui/text-field"

import { HEADER_POSITIONS, MAX_HEADER_TEXT, type HeaderField, type HeaderPosition } from "../options"

export function HeaderFieldRow({
  field,
  taken,
  labels,
  onChange,
  onRemove,
}: {
  field: HeaderField
  taken: HeaderPosition[]
  labels: Record<"text" | "placeholder" | "position" | "remove" | "left" | "center" | "right", string>
  onChange: (patch: Partial<HeaderField>) => void
  onRemove: () => void
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1">
        <TextField
          value={field.text}
          onChange={(event) => onChange({ text: event.target.value })}
          maxLength={MAX_HEADER_TEXT}
          aria-label={labels.text}
          placeholder={labels.placeholder}
          spellCheck={false}
          className="min-w-0 flex-1 px-2.5 text-[13px]"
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
