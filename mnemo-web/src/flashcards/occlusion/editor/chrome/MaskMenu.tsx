import { ContextMenuContent, ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu"

import type { EditorAction } from "../keys"
import type { MaskMenuItem } from "./mask-menu"

export function MaskMenuContent({
  items,
  onPick,
  keepFocusAfter,
}: {
  items: readonly MaskMenuItem[]
  onPick: (action: EditorAction) => void
  // Set for actions that put a caret on screen. Focus stays off the trigger.
  keepFocusAfter: { current: EditorAction | null }
}) {
  return (
    <ContextMenuContent
      opensDialog={() => {
        const renamed = keepFocusAfter.current === "rename"
        keepFocusAfter.current = null
        return renamed
      }}
    >
      {items.map((item) => (
        <MenuEntry key={item.action} item={item} onPick={onPick} keepFocusAfter={keepFocusAfter} />
      ))}
    </ContextMenuContent>
  )
}

function MenuEntry({
  item,
  onPick,
  keepFocusAfter,
}: {
  item: MaskMenuItem
  onPick: (action: EditorAction) => void
  keepFocusAfter: { current: EditorAction | null }
}) {
  return (
    <>
      {item.separatorBefore ? <ContextMenuSeparator /> : null}
      <ContextMenuItem
        icon={item.icon}
        hint={item.hint}
        danger={item.danger}
        disabled={item.disabled}
        onSelect={() => {
          keepFocusAfter.current = item.action
          onPick(item.action)
        }}
      >
        {item.label}
      </ContextMenuItem>
    </>
  )
}
