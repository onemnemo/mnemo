import { op } from "../model/ops"
import type { ClusterSettings } from "../model/document"
import type { MindmapOp } from "../model/ops"

export function palettePlan(templateId: string, clusters: readonly ClusterSettings[]): MindmapOp[] {
  const pinned = clusters.filter(
    (cluster) => cluster.templateId != null && cluster.templateId !== templateId,
  )
  return [
    op.layout({ template: templateId }),
    ...pinned.map((cluster) => op.layout({ root: cluster.rootId, template: "" })),
  ]
}
