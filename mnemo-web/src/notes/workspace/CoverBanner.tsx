import { useEffect, useState } from 'react';

import { useAssetObjectUrl } from '@/api/asset-blob';
import { fitCropToContainer, type Size } from '@/components/ui/image-editor/geometry';
import { useMeasuredWidth } from '@/lib/useMeasuredWidth';

import { coverCss } from './covers';
import { customCoverRequestPath, isCustomCover, parseCoverCrop } from './cover-upload';

/** The banner's fixed height in pixels; only its width follows the pane. */
export const COVER_BANNER_HEIGHT = 140;

/**
 * The page cover: a full-bleed banner over the document, or nothing. It carries
 * no controls of its own; changing and removing a cover live in the affordance
 * row under it, beside the icon control, so there is one place to look for the
 * header's controls whether or not a cover is set.
 *
 * The bytes load before either branch is chosen, because switching a note between
 * a preset and an uploaded cover would otherwise change how many hooks this runs.
 * A custom cover with a stored crop draws through `fitCropToContainer`, measuring
 * its own width so the frame can widen or narrow (the pane resizing, the sidebar
 * opening) without the crop sliding the subject out of view; one still uncropped,
 * unmeasured, or carrying a crop this build cannot parse falls back to plain cover
 * fit.
 *
 * A parsed crop with the natural size not in yet is a layout that has not been
 * computed, not a decision that it is uncropped: painting it plain would show the
 * whole picture for a frame and then snap to the crop the moment the size answers.
 * That image stays invisible until both answers are in, rather than choosing
 * a class ahead of the layout that decides which one is right.
 */
export function CoverBanner({
  token,
  crop,
  onBandWidth,
}: {
  token: string | null;
  crop: string | null;
  /** The banner's own measured width in pixels, for a caller framing a new crop against the same band. */
  onBandWidth?: (width: number) => void;
}) {
  const url = useAssetObjectUrl(customCoverRequestPath(token));
  const { ref, width } = useMeasuredWidth<HTMLDivElement>();
  const [natural, setNatural] = useState<Size | null>(null);

  useEffect(() => {
    onBandWidth?.(width);
  }, [width, onBandWidth]);

  // A new source invalidates whatever size the last one reported; the fallback framing
  // covers the gap until the new image's own load event answers.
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
  // A stored crop with no layout yet is a snap waiting to happen (the natural size or the
  // band's own width has not answered), not a picture that is genuinely uncropped.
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
