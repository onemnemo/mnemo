import { cn } from '@/lib/utils'

/** Three dots, laid out along the axis they belong to. */
export function Dots({ kind }: { kind: 'row' | 'col' }) {
  return (
    <span aria-hidden className={cn('notes-table-dots', kind === 'col' ? 'grid-flow-col' : 'grid-flow-row')}>
      {Array.from({ length: 3 }, (_unused, index) => (
        <span key={index} />
      ))}
    </span>
  )
}
