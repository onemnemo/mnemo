import { packageCollidingKeys, packageCollisions, replaceDiscards } from "@/components/transfer/import-queue"

import { PAYLOAD_OF } from "./route"
import type { LibraryImport } from "./useLibraryImport"

const PACKAGE_SINKS = ["notes", "cards", "maps"] as const

/**
 * What a Replace would overwrite, summed over every module. Each part counts only its own payload because
 * every part of a package has the same evidence.
 */
export function importConflicts(imports: Pick<LibraryImport, "queues" | "rows">, titleTakenKeys: ReadonlySet<string>) {
  const groupOf = new Map<string, string>()
  for (const sink of PACKAGE_SINKS) {
    for (const row of imports.queues[sink].queue) groupOf.set(row.key, row.group ?? row.key)
  }
  const toGroups = (keys: Iterable<string>) => new Set([...keys].map((key) => groupOf.get(key) ?? key))

  let count = titleTakenKeys.size
  let discards = 0
  const inLibraryKeys: string[] = []
  for (const sink of PACKAGE_SINKS) {
    const queue = imports.queues[sink].queue
    count += packageCollisions(queue, PAYLOAD_OF[sink])
    discards += replaceDiscards(queue, PAYLOAD_OF[sink])
    inLibraryKeys.push(...packageCollidingKeys(queue, PAYLOAD_OF[sink]))
  }
  const inLibrary = toGroups(inLibraryKeys)
  const titleTaken = toGroups(titleTakenKeys)
  const colliding = new Set([...inLibrary, ...titleTaken])
  const rows = imports.rows.filter((row) => row.status === "ready" && colliding.has(row.key)).length
  return { count, discards, inLibrary, titleTaken, rows }
}
