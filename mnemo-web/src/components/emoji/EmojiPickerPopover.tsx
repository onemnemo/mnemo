import { Popover } from "radix-ui"
import { useState } from "react"
import type { ReactNode, RefObject } from "react"

import { EmojiPicker } from "./EmojiPicker"

export interface EmojiPickerAnchor {
  getBoundingClientRect: () => DOMRect
  readonly contextElement?: Element
}

// Pass anchor instead of children with no React trigger and also pass onCloseAutoFocus.
export function EmojiPickerPopover({
  value,
  context,
  label,
  onChange,
  children,
  anchor,
  open: openProp,
  onOpenChange,
  onCloseAutoFocus,
}: {
  value: string | null
  context?: string
  label: string
  onChange: (next: string | null) => void
  children?: ReactNode
  anchor?: RefObject<EmojiPickerAnchor>
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onCloseAutoFocus?: (event: Event) => void
}) {
  const [openState, setOpenState] = useState(false)
  const open = openProp ?? openState
  const setOpen = (next: boolean) => {
    setOpenState(next)
    onOpenChange?.(next)
  }
  const commit = (next: string | null) => {
    onChange(next)
    setOpen(false)
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      {anchor ? (
        <Popover.Anchor virtualRef={anchor} />
      ) : (
        <Popover.Trigger asChild>{children}</Popover.Trigger>
      )}
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          collisionPadding={8}
          aria-label={label}
          onCloseAutoFocus={onCloseAutoFocus}
          className="animate-pop-in z-[145] overflow-hidden rounded-pop bg-surface-float shadow-pop focus:outline-none"
        >
          <EmojiPicker
            value={value}
            context={context}
            onSelect={(char) => commit(char)}
            onClear={() => commit(null)}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
