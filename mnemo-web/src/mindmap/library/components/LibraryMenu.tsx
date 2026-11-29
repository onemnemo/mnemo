import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu"

import type { LibraryMenuEntry } from "../menu-items"

export function LibraryMenuItems({ entries }: { entries: readonly LibraryMenuEntry[] }): ReactNode {
  return entries.map((entry) =>
    entry.kind === "separator" ? (
      <MenuSeparator key={entry.id} />
    ) : (
      <MenuItem key={entry.id} icon={entry.icon} danger={entry.danger} disabled={entry.disabled} onSelect={entry.run}>
        {entry.label}
      </MenuItem>
    ),
  )
}

export function renderContextMenu(entries: readonly LibraryMenuEntry[]): ReactNode {
  return entries.map((entry) =>
    entry.kind === "separator" ? (
      <ContextMenuSeparator key={entry.id} />
    ) : (
      <ContextMenuItem key={entry.id} icon={entry.icon} danger={entry.danger} disabled={entry.disabled} onSelect={entry.run}>
        {entry.label}
      </ContextMenuItem>
    ),
  )
}

const CARD_BUTTON_CLASS =
  "grid size-7 place-items-center rounded-md bg-canvas/90 text-ink-3 opacity-0 backdrop-blur-sm transition-opacity hover:bg-frame-active hover:text-ink focus-visible:opacity-100 aria-expanded:opacity-100 group-hover/card:opacity-100"

export function LibraryMenuButton({
  label,
  entries,
  className = CARD_BUTTON_CLASS,
}: {
  label: string
  entries: readonly LibraryMenuEntry[]
  className?: string
}) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          onClick={(event) => {
            event.stopPropagation()
            event.preventDefault()
          }}
          onPointerDown={(event) => event.stopPropagation()}
          className={className}
        >
          <AppIcon name="common/dots-vertical" size={15} />
        </button>
      </MenuTrigger>
      <MenuContent align="end">
        <LibraryMenuItems entries={entries} />
      </MenuContent>
    </Menu>
  )
}

export function LibraryContextMenu({
  entries,
  children,
}: {
  entries: readonly LibraryMenuEntry[]
  children: ReactNode
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>{renderContextMenu(entries)}</ContextMenuContent>
    </ContextMenu>
  )
}
