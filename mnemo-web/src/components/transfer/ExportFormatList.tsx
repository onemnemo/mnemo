import { RadioMark } from "@/components/ui/radio"
import { cn } from "@/lib/utils"

export interface ExportFormatOption {
  formatId: string
  label: string
  caption: string
  extension: string
}

export function ExportFormatList({
  groupLabel,
  contents,
  formats,
  selected,
  busy,
  unavailable,
  onSelect,
}: {
  groupLabel: string
  contents: string
  formats: readonly ExportFormatOption[]
  selected: string | null
  busy: boolean
  unavailable: string
  onSelect: (formatId: string) => void
}) {
  return (
    <div className="flex flex-1 flex-col gap-3 px-3 pt-5 pb-3">
      <p className="truncate px-3 text-[13px] text-ink-2">{contents}</p>
      {formats.length === 0 ? (
        <p className="px-3 text-[12px] text-danger">{unavailable}</p>
      ) : formats.length === 1 ? (
        <div className="flex h-[52px] items-center gap-3 rounded-md bg-canvas-sunken px-3">
          <FormatText format={formats[0]} />
        </div>
      ) : (
        <div role="radiogroup" aria-label={groupLabel} className="flex flex-col">
          {formats.map((format) => {
            const checked = format.formatId === selected
            return (
              <label
                key={format.formatId}
                className={cn(
                  "relative flex h-[52px] cursor-pointer items-center gap-3 rounded-md px-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent",
                  checked ? "bg-canvas-sunken" : "hover:bg-canvas-sunken/60",
                  busy && "pointer-events-none opacity-60",
                )}
              >
                <input
                  type="radio"
                  name="transfer-format"
                  className="absolute size-px opacity-0"
                  checked={checked}
                  disabled={busy}
                  onChange={() => onSelect(format.formatId)}
                />
                <RadioMark checked={checked} />
                <FormatText format={format} />
              </label>
            )
          })}
        </div>
      )}
    </div>
  )
}

function FormatText({ format }: { format: ExportFormatOption }) {
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] text-ink">{format.label}</span>
        {format.caption ? (
          <span className="mt-px block truncate text-[12px] text-ink-2">{format.caption}</span>
        ) : null}
      </span>
      <span className="text-[12px] text-ink-2">{format.extension}</span>
    </>
  )
}
