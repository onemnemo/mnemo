import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'

import { AppIcon } from '@/components/icon/AppIcon'
import { cn } from '@/lib/utils'

/**
 * The add rail: a long thin bar rather than a button at one end, so the target is
 * the whole edge and "add a row" is wherever you happen to be looking. The plus is
 * centred because that is where the eye lands, not because that is the part that
 * works.
 */
export function Rail({
  kind,
  label,
  shown,
  style,
  onPointerDown,
}: {
  kind: 'row' | 'col'
  label: string
  /** Whether the edge it belongs to is being reached for. */
  shown: boolean
  style: CSSProperties
  onPointerDown: (event: ReactPointerEvent) => void
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      data-shown={shown ? '' : undefined}
      onPointerDown={onPointerDown}
      style={style}
      className={cn('notes-table-rail', kind === 'row' ? 'cursor-s-resize' : 'cursor-e-resize')}
    >
      <AppIcon name="plus" size={13} />
    </button>
  )
}
