import type { Ref } from 'react';

import { AppIcon } from '@/components/icon/AppIcon';
import type { IconName } from '@/components/icon/icon-registry';

interface DragGhostProps {
  icon: IconName;
  label: string;
  /** Shown as a badge when more than one thing is carried. */
  count?: number;
  /** The drag moves the ghost with a transform, so it is parked at the origin until then. */
  ref?: Ref<HTMLDivElement>;
}

/** The pill that follows the pointer while a block, row or column is carried. */
export function DragGhost({ icon, label, count = 1, ref }: DragGhostProps) {
  return (
    <div
      ref={ref}
      aria-hidden
      data-drag-ghost=""
      className="pointer-events-none fixed left-0 top-0 z-[999] inline-flex h-8 max-w-[300px] items-center gap-2 rounded-pop bg-surface-float pl-2 pr-2.5 text-[13px] text-ink shadow-pop"
    >
      <AppIcon name={icon} size={15} className="shrink-0 text-ink-3" />
      <span className="min-w-0 truncate">{label}</span>
      {count > 1 ? (
        <span className="ml-0.5 shrink-0 rounded-[4px] bg-frame-active px-1.5 text-[11.5px] font-medium tabular-nums text-ink-2">
          {count}
        </span>
      ) : null}
    </div>
  );
}
