const fresh = new Set<string>()

export const markFresh = (id: string): void => void fresh.add(id)
export const isFresh = (id: string | undefined): boolean => id !== undefined && fresh.has(id)
export const forgetFresh = (id: string | undefined): void => void (id !== undefined && fresh.delete(id))
