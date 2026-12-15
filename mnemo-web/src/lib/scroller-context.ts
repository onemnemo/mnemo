import { createContext, type RefObject } from "react"

/**
 * The element that scrolls the open note vertically. Blocks drawn through the portal layer cannot find it
 * through their React ancestors. The surface that owns it provides it here.
 */
export const NoteScrollerContext = createContext<RefObject<HTMLElement | null> | null>(null)

/** Whether the open note takes edits right now. Null outside a note surface that tracks it. */
export const NoteEditableContext = createContext<boolean | null>(null)
