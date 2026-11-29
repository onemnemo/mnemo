export type KeybindScope = "Global" | "Local"

export interface KeybindBinding {
  kind: "Chord" | "Sequence"
  chord?: string | null
  sequence?: string[] | null
}

export interface Keybind {
  actionId: string
  namespace: string
  scope: KeybindScope
  module?: string | null
  enabled: boolean
  allowedDuringTextCapture: boolean
  toggleOnRepeat: boolean
  labelKey?: string | null
  descriptionKey?: string | null
  categoryKey?: string | null
  bindings: KeybindBinding[]
  isOverridden: boolean
}

// Matching is one-shot.
export type KeybindHandler = () => void
