import { Switch } from "@/components/ui/switch"

import { PdfRow } from "./PdfRow"

export function PdfToggle({
  label,
  hint,
  on,
  onChange,
}: {
  label: string
  hint?: string
  on: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <PdfRow label={label} hint={hint}>
      <Switch checked={on} onChange={onChange} label={label} />
    </PdfRow>
  )
}
