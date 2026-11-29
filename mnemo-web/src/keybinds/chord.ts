// Chords look like Alt+Ctrl+Primary+Shift+KeyToken. Primary is Cmd on macOS and Ctrl elsewhere.

export interface ParsedChord {
  alt: boolean
  ctrl: boolean
  primary: boolean
  shift: boolean
  // Avalonia-style key token. Examples are K, D1 and OemComma.
  key: string
}

export const MAC_PATTERN = /Mac|iPhone|iPad|iPod/

export const isMac = typeof navigator !== "undefined" && MAC_PATTERN.test(navigator.platform || navigator.userAgent)

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable
}

export function parseChord(canonical: string): ParsedChord {
  const parts = canonical.split("+").map((p) => p.trim()).filter(Boolean)
  const key = parts.pop() ?? ""
  const chord: ParsedChord = { alt: false, ctrl: false, primary: false, shift: false, key }
  for (const part of parts) {
    switch (part.toLowerCase()) {
      case "alt":
        chord.alt = true
        break
      case "ctrl":
      case "control":
        chord.ctrl = true
        break
      case "primary":
      case "cmd":
      case "meta":
        chord.primary = true
        break
      case "shift":
        chord.shift = true
        break
    }
  }
  return chord
}

export function eventKeyToken(event: KeyboardEvent): string | null {
  const code = event.code
  const letter = /^Key([A-Z])$/.exec(code)
  if (letter) return letter[1]
  const digit = /^Digit([0-9])$/.exec(code)
  if (digit) return `D${digit[1]}`
  const fn = /^F([1-9]|1[0-2])$/.exec(code)
  if (fn) return code
  // Shipped actions bind the numpad tokens so a recorder must produce them.
  const numpad = /^Numpad([0-9])$/.exec(code)
  if (numpad) return `NumPad${numpad[1]}`
  const named = NAMED_CODES[code]
  if (named) return named

  // Some input paths leave code empty so the logical key is used.
  return code ? null : logicalKeyToken(event.key)
}

export function logicalKeyToken(key: string): string | null {
  if (/^[a-zA-Z]$/.test(key)) return key.toUpperCase()
  if (/^[0-9]$/.test(key)) return `D${key}`
  if (/^F([1-9]|1[0-2])$/.test(key)) return key
  if (key === " ") return "Space"
  return NAMED_KEYS[key] ?? null
}

const NAMED_KEYS: Record<string, string> = {
  Enter: "Enter",
  Escape: "Escape",
  Tab: "Tab",
  Backspace: "Back",
  Delete: "Delete",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  ArrowUp: "Up",
  ArrowDown: "Down",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  ",": "OemComma",
  ".": "OemPeriod",
  "/": "OemQuestion",
  ";": "OemSemicolon",
  "'": "OemQuotes",
  "[": "OemOpenBrackets",
  "]": "OemCloseBrackets",
  "\\": "OemPipe",
  "-": "OemMinus",
  "=": "OemPlus",
  "`": "OemTilde",
}

const NAMED_CODES: Record<string, string> = {
  Enter: "Enter",
  Escape: "Escape",
  Space: "Space",
  Tab: "Tab",
  Backspace: "Back",
  Delete: "Delete",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  ArrowUp: "Up",
  ArrowDown: "Down",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  Comma: "OemComma",
  Period: "OemPeriod",
  Slash: "OemQuestion",
  Semicolon: "OemSemicolon",
  Quote: "OemQuotes",
  BracketLeft: "OemOpenBrackets",
  BracketRight: "OemCloseBrackets",
  Backslash: "OemPipe",
  Minus: "OemMinus",
  Equal: "OemPlus",
  Backquote: "OemTilde",
  NumpadAdd: "Add",
  NumpadSubtract: "Subtract",
  NumpadMultiply: "Multiply",
  NumpadDivide: "Divide",
  NumpadDecimal: "Decimal",
  NumpadEnter: "Enter",
}

// Returns null while only modifiers are held so the caller keeps listening.
export function chordFromEvent(event: KeyboardEvent): string | null {
  const key = eventKeyToken(event)
  if (!key) return null

  const parts: string[] = []
  // Alphabetical to match CanonicalKeyGestureCodec.
  if (event.altKey) parts.push("Alt")
  if (isMac ? event.ctrlKey : false) parts.push("Ctrl")
  if (isMac ? event.metaKey : event.ctrlKey) parts.push("Primary")
  if (event.shiftKey) parts.push("Shift")
  parts.push(key)
  return parts.join("+")
}

export function matchesEvent(chord: ParsedChord, event: KeyboardEvent): boolean {
  if (eventKeyToken(event) !== chord.key) return false
  if (event.shiftKey !== chord.shift) return false
  if (event.altKey !== chord.alt) return false

  if (isMac) {
    return event.metaKey === chord.primary && event.ctrlKey === chord.ctrl
  }
  // Off macOS Primary is the Ctrl key. Meta is never used in chords.
  const ctrlWanted = chord.primary || chord.ctrl
  return event.ctrlKey === ctrlWanted && !event.metaKey
}

const MOD_LABELS_MAC = { primary: "⌘", alt: "⌥", shift: "⇧", ctrl: "⌃" }
const MOD_LABELS_OTHER = { primary: "Ctrl", alt: "Alt", shift: "Shift", ctrl: "Ctrl" }

const KEY_DISPLAY: Record<string, string> = {
  OemComma: ",",
  OemPeriod: ".",
  OemQuestion: "/",
  OemSemicolon: ";",
  OemQuotes: "'",
  OemOpenBrackets: "[",
  OemCloseBrackets: "]",
  OemPipe: "\\",
  OemMinus: "-",
  OemPlus: "+",
  OemTilde: "`",
  Left: "←",
  Right: "→",
  Up: "↑",
  Down: "↓",
  Back: "⌫",
  Delete: "Del",
  Escape: "Esc",
  Return: "Enter",
  PageUp: "PgUp",
  PageDown: "PgDn",
  Add: "Num +",
  Subtract: "Num -",
  Multiply: "Num *",
  Divide: "Num /",
  Decimal: "Num .",
}

function keyLabel(key: string): string {
  const mapped = KEY_DISPLAY[key]
  if (mapped) return mapped
  const digit = /^D([0-9])$/.exec(key)
  if (digit) return digit[1]
  const numpad = /^NumPad([0-9])$/.exec(key)
  if (numpad) return `Num ${numpad[1]}`
  return key
}

export function formatChordParts(canonical: string): string[] {
  const chord = parseChord(canonical)
  const labels = isMac ? MOD_LABELS_MAC : MOD_LABELS_OTHER
  const parts: string[] = []
  // Order matches the desktop pill.
  if (chord.primary) parts.push(labels.primary)
  // Off macOS Primary and Ctrl are one key so printing both asks for it twice.
  if (chord.ctrl && (isMac || !chord.primary)) parts.push(labels.ctrl)
  if (chord.alt) parts.push(labels.alt)
  if (chord.shift) parts.push(labels.shift)
  parts.push(keyLabel(chord.key))
  return parts
}

export function formatChord(canonical: string): string {
  const parts = formatChordParts(canonical)
  return isMac ? parts.join("") : parts.join(" ")
}
