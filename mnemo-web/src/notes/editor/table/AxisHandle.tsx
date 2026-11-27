import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'

import { Menu, MenuContent, MenuTrigger } from '@/components/ui/menu'

import { Dots } from './Dots'

/**
 * The handle for one row or column.
 *
 * One control, pressed once. The press selects, the release of a quick click
 * opens the menu, and a drag instead of a click reorders, so the three things you
 * can want from a column are three ways of putting a finger on the same object
 * rather than a queue of clicks.
 *
 * It is the same pill either way, quiet while it only says "this column is a thing you can hold"
 * and filled once it is the one being talked about. The hit target is the whole strip, so
 * nothing moves under the pointer between the press and the click.
 */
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
            // The menu opens on release, once the press is known to be a click. Radix
            // opens on the press itself unless it is told the event is already handled.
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
