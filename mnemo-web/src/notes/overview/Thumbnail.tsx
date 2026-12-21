import { useAssetObjectUrl } from '@/api/asset-blob';
import { NoteMark } from '@/library/tree/NoteMark';

import { coverCss } from '../workspace/covers';
import { customCoverRequestPath } from '../workspace/cover-upload';
import type { OverviewRow } from './overview-model';

export function Thumbnail({ row }: { row: OverviewRow }) {
  const url = useAssetObjectUrl(customCoverRequestPath(row.cover));
  const css = coverCss(row.cover);

  return (
    <span
      aria-hidden
      className="relative grid h-[54px] w-[72px] shrink-0 place-items-center overflow-hidden rounded-lg bg-canvas-sunken"
      style={css ? { background: css } : undefined}
    >
      {url ? <img src={url} alt="" draggable={false} className="absolute inset-0 size-full object-cover" /> : null}
      <span className="relative scale-125">
        <NoteMark icon={row.icon} empty={row.isEmpty} database={row.isDatabase} />
      </span>
    </span>
  );
}
