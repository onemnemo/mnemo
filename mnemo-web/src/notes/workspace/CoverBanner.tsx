import { useEffect, useState } from 'react';

import { useAssetObjectUrl } from '@/api/asset-blob';
import { fitCropToContainer, type Size } from '@/components/ui/image-editor/geometry';
import { useMeasuredWidth } from '@/lib/useMeasuredWidth';

import { coverCss } from './covers';
import { customCoverRequestPath, isCustomCover, parseCoverCrop } from './cover-upload';

export const COVER_BANNER_HEIGHT = 140;

export function CoverBanner({
  token,
  crop,
  onBandWidth,
}: {
  token: string | null;
  crop: string | null;
  onBandWidth?: (width: number) => void;
}) {
  const url = useAssetObjectUrl(customCoverRequestPath(token));
  const { ref, width } = useMeasuredWidth<HTMLDivElement>();
  const [natural, setNatural] = useState<Size | null>(null);

  useEffect(() => {
    onBandWidth?.(width);
  }, [width, onBandWidth]);

  useEffect(() => {
    setNatural(null);
  }, [url]);

  const css = coverCss(token);
  if (css) return <div ref={ref} className="h-[140px] w-full overflow-hidden" style={{ background: css }} />;
  if (!isCustomCover(token)) return null;

  const parsed = parseCoverCrop(crop);
  const layout =
    parsed && natural && width > 0
      ? fitCropToContainer(parsed, { width, height: COVER_BANNER_HEIGHT }, natural)
      : null;
  const cropped = layout !== null && layout.width > 0 && layout.height > 0;
  // A stored crop with no layout yet is pending.
  const layoutPending = parsed !== null && layout === null;

  return (
    <div ref={ref} className="relative h-[140px] w-full overflow-hidden bg-canvas-sunken">
      {url === null ? null : (
        <img
          src={url}
          alt=""
          draggable={false}
          onLoad={(event) =>
            setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
          }
          className={
            (cropped ? 'absolute max-w-none select-none' : 'h-full w-full object-cover object-center') +
            (layoutPending ? ' opacity-0' : '')
          }
          style={
            cropped ? { width: layout.width, height: layout.height, left: layout.left, top: layout.top } : undefined
          }
        />
      )}
    </div>
  );
}
