import { useEffect, useRef, type RefObject } from "react"

import { isTyping } from "../../page/route-guards"
import { isPageKey } from "../../page/usePageKeys"
import type { GroupBinding } from "./binding"
import { optionForKey, type ToolbarGroup } from "./groups"

export function useGroupKeys(
  group: ToolbarGroup | null,
  binding: GroupBinding | null,
  onClose: () => void,
  scope: RefObject<HTMLElement | null>,
  suspended: boolean,
): void {
  const live = useRef({ binding, onClose, suspended })
  live.current = { binding, onClose, suspended }

  useEffect(() => {
    if (!group) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        live.current.suspended ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        isTyping(event.target) ||
        !(scope.current?.contains(event.target as Node) || isPageKey(event))
      ) {
        return
      }
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        live.current.onClose()
        return
      }
      const option = optionForKey(group, event.key)
      if (!option) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      live.current.binding?.pick(option.id)
      if (group.closesOnKey) {
        live.current.onClose()
      }
    }

    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [group, scope])
}
