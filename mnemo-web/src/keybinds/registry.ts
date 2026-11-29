import type { KeybindHandler } from "./types"

// Handlers are registered by the feature that owns the behavior.
const handlers = new Map<string, KeybindHandler>()

export function registerKeybindAction(actionId: string, handler: KeybindHandler): () => void {
  handlers.set(actionId, handler)
  return () => {
    if (handlers.get(actionId) === handler) handlers.delete(actionId)
  }
}

export function getKeybindHandler(actionId: string): KeybindHandler | undefined {
  return handlers.get(actionId)
}
