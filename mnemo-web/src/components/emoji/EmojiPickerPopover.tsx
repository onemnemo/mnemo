import { useState } from "react"
import type { ReactNode, RefObject } from "react"

import { MODAL_MENU_CLASS } from "@/components/ui/modal-menu"
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { loadEmojiIndex } from "@/emoji/dataset"
import { readRecentEmoji } from "@/emoji/recent"
import { warmEmojiGlyphs } from "@/emoji/warm"
import { cn } from "@/lib/utils"

import { EmojiPicker } from "./EmojiPicker"

// Starts the glyph warm-up when the button is hovered or focused, before the click opens the picker.
function prepare() {
  loadEmojiIndex().then(
    (index) => warmEmojiGlyphs([...readRecentEmoji(), ...index.all.map((entry) => entry.char)]),
    // The picker reports its own load failure when it opens.
    () => {},
  )
}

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
    <Popover open={open} onOpenChange={setOpen}>
      {anchor ? (
        <PopoverAnchor virtualRef={anchor} />
      ) : (
        <PopoverTrigger asChild onPointerEnter={prepare} onFocus={prepare}>
          {children}
        </PopoverTrigger>
      )}
      <PopoverContent sideOffset={6} label={label} onCloseAutoFocus={onCloseAutoFocus} className={cn(MODAL_MENU_CLASS, "overflow-hidden p-0")}>
        <EmojiPicker value={value} context={context} onSelect={(char) => commit(char)} onClear={() => commit(null)} />
      </PopoverContent>
    </Popover>
  )
}
