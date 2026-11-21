/** Maps made this session that are not opened yet, so only a new map gets the rename and the starter card. */
const fresh = new Set<string>()

export const markFresh = (id: string): void => void fresh.add(id)
export const isFresh = (id: string | undefined): boolean => id !== undefined && fresh.has(id)
export const forgetFresh = (id: string | undefined): void => void (id !== undefined && fresh.delete(id))
