import { apiFetch, apiSend, jsonBody } from "@/api/client"

import type { Keybind, KeybindBinding } from "./types"

export function fetchKeybinds(): Promise<Keybind[]> {
  return apiFetch<Keybind[]>("/keybinds")
}

// An empty list unbinds without disabling.
export function putKeybindOverride(
  actionId: string,
  bindings: KeybindBinding[],
  enabled = true,
): Promise<void> {
  return apiSend(`/keybinds/${encodeURIComponent(actionId)}`, jsonBody({ enabled, bindings }, "PUT"))
}

export function deleteKeybindOverride(actionId: string): Promise<void> {
  return apiSend(`/keybinds/${encodeURIComponent(actionId)}`, { method: "DELETE" })
}

export function resetKeybindOverrides(): Promise<void> {
  return apiSend("/keybinds", { method: "DELETE" })
}
