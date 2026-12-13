import { useDropZone } from "@/library/drop-zone"

import { TrashZone } from "./DropZones"
import type { Mode } from "./navigation"
import { ProfileRow } from "./ProfileRow"

export function SidebarFoot({ mode }: { mode: Mode }) {
  const { zone, over } = useDropZone()
  return <div className="pt-2">{zone === "trash" ? <TrashZone over={over} /> : <ProfileRow mode={mode} />}</div>
}
