import { apiFetch } from "@/api/client"

export interface MindmapFindHit {
  elementId: string
  text: string
  path: string
}

export interface MindmapFindResult {
  revision: number
  hits: MindmapFindHit[]
}

export function findInMindmap(mapId: string, query: string, signal?: AbortSignal): Promise<MindmapFindResult> {
  return apiFetch<MindmapFindResult>(
    `/mindmaps/${encodeURIComponent(mapId)}/find?q=${encodeURIComponent(query)}`,
    { signal },
  )
}
