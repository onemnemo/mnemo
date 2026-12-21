import { createContext, type RefObject } from "react"

/**
 * The element that scrolls the open note vertically. Blocks drawn through the portal layer cannot find it
 * through their React ancestors. The surface that owns it provides it here.
 */
export const NoteScrollerContext = createContext<RefObject<HTMLElement | null> | null>(null)

/** Whether the open note takes edits right now. Null outside a note surface that tracks it. */
export const NoteEditableContext = createContext<boolean | null>(null)

/** The database that takes the whole width of its page. Null where every block keeps the note width. */
export const FillingDatabaseContext = createContext<string | null>(null)

/**
 * How far past the text column a wide table or board may run, in pixels. The value itself is read from CSS because
 * a nested block has none. A change here tells a block to read it again. Its own size does not change with it.
 */
export const NoteOverhangContext = createContext(0)
