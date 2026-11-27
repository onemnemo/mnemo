import type { TrashPurgeResultDto } from "./types"

export interface PurgeManyResult {
  purged: number
  /** Entries still held back by another entry that could not be deleted. */
  blocked: number
  /** A request threw, so the counts cover only what happened before it. */
  failed: boolean
}

/**
 * Deletes entries for good, in order. A container deleted before its child is blocked until the
 * child is gone, so each blocked entry gets another go once everything blocking it has been purged.
 */
export async function purgeMany(
  ids: readonly string[],
  purge: (id: string) => Promise<TrashPurgeResultDto>,
): Promise<PurgeManyResult> {
  const gone = new Set<string>()
  let waiting: { id: string; blockers: string[] }[] = []
  try {
    for (const id of ids) {
      const result = await purge(id)
      if (result.purged) gone.add(id)
      else waiting.push({ id, blockers: result.blockingEntryIds })
    }

    for (let progress = true; progress && waiting.length > 0; ) {
      progress = false
      const still: typeof waiting = []
      for (const item of waiting) {
        if (!item.blockers.every((id) => gone.has(id))) {
          still.push(item)
          continue
        }
        const result = await purge(item.id)
        if (result.purged) {
          gone.add(item.id)
          progress = true
        } else still.push({ id: item.id, blockers: result.blockingEntryIds })
      }
      waiting = still
    }
  } catch {
    return { purged: gone.size, blocked: waiting.length, failed: true }
  }
  return { purged: gone.size, blocked: waiting.length, failed: false }
}
