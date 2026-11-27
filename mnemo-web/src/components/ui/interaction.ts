/** A 2px accent ring for keyboard focus only, so a mouse click never leaves one behind. */
export const FOCUS =
  "outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-1 focus-visible:outline-accent"

/** The same ring drawn inside the control, for rows that clip or sit flush against a neighbour. */
export const FOCUS_INSET =
  "outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent"

/** Quieter and inert: not clickable, not reachable by pointer. */
export const DISABLED =
  "disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45"

/** Pressing scales the control to 98.5%; reduced motion keeps it flat. */
export const PRESS = "active:scale-[0.985] motion-reduce:active:scale-100"
