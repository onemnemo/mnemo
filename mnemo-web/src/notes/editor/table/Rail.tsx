import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'

import { AppIcon } from '@/components/icon/AppIcon'
import { cn } from '@/lib/utils'

export function Rail({
  kind,
  label,
  shown,
  style,
  onPointerDown,
}: {
  kind: 'row' | 'col'
  label: string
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
