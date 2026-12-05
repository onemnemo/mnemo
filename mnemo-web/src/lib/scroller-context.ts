import { createContext, type RefObject } from "react"

/**
 * The element that scrolls the open note vertically. A surface that owns such a scroller provides it
 * so a block drawn through the portal layer, whose React ancestors are not the scroller's, can find it.
 */
export const NoteScrollerContext = createContext<RefObject<HTMLElement | null> | null>(null)

/** Whether the open note takes edits right now. Null outside a note surface that tracks it. */
export const NoteEditableContext = createContext<boolean | null>(null)
