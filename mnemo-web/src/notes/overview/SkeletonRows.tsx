import { Skeleton } from '@/components/ui/skeleton';

const SKELETON_ROWS = 8;

export function SkeletonRows({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="overflow-hidden rounded-lg bg-canvas shadow-[0_0_0_1px_var(--line-soft)]"
    >
      {Array.from({ length: SKELETON_ROWS }, (_, index) => (
        <div key={index} className="flex h-[38px] items-center gap-3 border-t border-line px-3 first:border-t-0">
          <Skeleton className="size-4 shrink-0 rounded-sm" />
          <Skeleton className="h-3" style={{ width: `${30 + ((index * 17) % 35)}%` }} />
        </div>
      ))}
    </div>
  );
}
