import { Switch } from "@/components/ui/switch"

/** The switch every boolean settings row renders. */
export function ToggleControl({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  /** Accessible name, since the visible label lives in the row shell. */
  label: string
}) {
  return <Switch checked={checked} onChange={onChange} disabled={disabled} label={label} />
}
