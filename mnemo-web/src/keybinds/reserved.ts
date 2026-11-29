import { eventKeyToken, isMac, logicalKeyToken, parseChord } from "./chord"

// PhotinoX has no switch to turn these accelerators off.
// The guard uses physical Ctrl and Cmd since Ctrl+P on macOS moves the caret.
export interface KeyPress {
  readonly key: string
  readonly ctrl: boolean
  readonly meta: boolean
  readonly alt: boolean
  readonly shift: boolean
}

export function isReservedPress(press: KeyPress, apple: boolean): boolean {
  if (press.key === "F5") return true
  if (press.alt) return false
  if (!press.ctrl && !press.meta) return false
  if (press.key === "R") return true
  if (press.shift || press.key !== "P") return false
  return apple ? press.meta : press.ctrl
}

export function isReservedEvent(event: KeyboardEvent, apple: boolean): boolean {
  const modifiers = { ctrl: event.ctrlKey, meta: event.metaKey, alt: event.altKey, shift: event.shiftKey }
  const readings = [eventKeyToken(event), logicalKeyToken(event.key)]
  return readings.some((key) => key !== null && isReservedPress({ key, ...modifiers }, apple))
}

export function isReservedChord(canonical: string, apple: boolean = isMac): boolean {
  const chord = parseChord(canonical)
  return isReservedPress(
    {
      key: chord.key,
      ctrl: apple ? chord.ctrl : chord.ctrl || chord.primary,
      meta: apple ? chord.primary : false,
      alt: chord.alt,
      shift: chord.shift,
    },
    apple,
  )
}
