import { firstChord, useKeybindStore } from "@/keybinds/store"

import type { GroupOption } from "./groups"

export function useOptionChord(): (option: GroupOption) => string | undefined {
  const byAction = useKeybindStore((s) => s.byAction)
  return (option) => option.key ?? (option.action ? firstChord(byAction[option.action]) : undefined)
}
