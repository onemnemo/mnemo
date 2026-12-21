/** The tip beside a property's name on a row's page that shows its description, where it has one. */

import { InfoTip } from "@/components/ui/info-tip"
import { useT } from "@/i18n/useT"

import type { Property } from "../model/schema"

export function PropertyTip({ property }: { property: Property }) {
  const t = useT()
  const text = property.description?.trim() ?? ""
  if (text === "") return null
  return (
    <InfoTip label={t("NotesEditor", "DatabasePropertyDescription")}>
      <span className="[overflow-wrap:anywhere]">{text}</span>
    </InfoTip>
  )
}
