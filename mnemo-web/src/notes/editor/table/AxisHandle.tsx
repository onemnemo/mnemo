import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'

import { Menu, MenuContent, MenuTrigger } from '@/components/ui/menu'

import { Dots } from './Dots'

export function AxisHandle({
  kind,
  at,
  on,
  label,
  open,
  onDown,
  onOpenChange,
  children,
}: {
  kind: 'row' | 'col'
  at: number
  on: boolean
  label: string
  open: boolean
  onDown: (event: ReactPointerEvent, kind: 'row' | 'col', at: number) => void
  onOpenChange: (open: boolean, kind: 'row' | 'col', at: number) => void
  children: ReactNode
}) {
  return (
    <div onPointerDown={(event) => onDown(event, kind, at)} className="size-full">
      <Menu open={open} onOpenChange={(next) => onOpenChange(next, kind, at)}>
        <MenuTrigger asChild>
          <button
            type="button"
            tabIndex={-1}
            aria-label={label}
            className="notes-table-handle"
            // Radix opens on press so handling the event here defers the menu to release.
            onPointerDown={(event) => {
              if (event.button === 0) event.preventDefault()
            }}
          >
            <span data-on={on ? 'true' : undefined} data-axis={kind}>
              <Dots kind={kind} />
            </span>
          </button>
        </MenuTrigger>
        <MenuContent align="start">{children}</MenuContent>
      </Menu>
    </div>
  )
}
