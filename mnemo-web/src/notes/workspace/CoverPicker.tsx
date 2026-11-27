import { Popover } from 'radix-ui';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { fetchAssetBlobUrl } from '@/api/asset-blob';
import { AppIcon } from '@/components/icon/AppIcon';
import { isWholeCrop, type ImageCrop } from '@/components/ui/image-editor/geometry';
import { editImage } from '@/components/ui/image-editor/store';
import { FOCUS, PRESS } from '@/components/ui/interaction';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';

import { NOTE_COVERS } from './covers';
import {
  customCoverRequestPath,
  isCustomCover,
  parseCoverCrop,
  serializeCoverCrop,
  uploadCover,
} from './cover-upload';
import { moveSwatchFocus } from './cover-swatch-keys';

/**
 * The band aspect assumed when the banner cannot be measured, such as opening the editor
 * before any cover has ever been set. Matches the design prototype's own cover ratio.
 */
const COVER_BAND_ASPECT_FALLBACK = 30 / 7;

/** A patch to the two fields a cover choice ever touches together. */
export interface CoverChange {
  cover: string | null;
  coverCrop: string | null;
}

/** The crop to store for a confirmed edit, null instead of a no-op crop over the whole source. */
function storedCrop(crop: ImageCrop): string | null {
  return isWholeCrop(crop) ? null : serializeCoverCrop(crop);
}

/**
 * A popover of cover swatches, an upload for an image of the user's own, a reposition
 * for one already set, and a clear option once one is set. Open state is optionally
 * controlled, so the note's actions menu can raise the same picker the inline
 * affordance uses rather than growing a second one of its own.
 *
 * Upload and reposition both hand off to the shared image editor dialog rather than a
 * native file input: the same crop frame both add a cover and adjust one already set,
 * so the two flows cannot drift the way two separate pickers eventually would. The
 * popover closes before the dialog opens (the ticket below still guards a stale result
 * against whatever the popover was reopened to choose in the meantime), so the two
 * floating layers are never on screen together.
 */
export function CoverPicker({
  token,
  coverCrop,
  measureBandAspect,
  onChange,
  children,
  open: openProp,
  onOpenChange,
}: {
  token: string | null;
  coverCrop: string | null;
  /** The banner's live width over its fixed height, read fresh each time the editor opens. */
  measureBandAspect: () => number;
  onChange: (next: CoverChange) => void;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const t = useT();
  const nt = (key: string) => t('Notes', key);
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };

  const [problem, setProblem] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  // A rejection belongs to the session that showed it, but the picker itself closes
  // before the editor dialog even opens, so a failure that lands in the background
  // arrives while this is already closed and would otherwise show as nothing at all.
  // The latch is only the secondary record, kept for whoever reopens the popover;
  // `fail` below fires the toast that is the actual user-visible signal. Only a
  // closing counts as the session ending, so the latch clears on the way out rather
  // than on the way back in; keyed on open rather than on the toggle, because the
  // note's actions menu drives that prop from the outside.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) setProblem(null);
    wasOpen.current = open;
  }, [open]);

  // Every deliberate choice and every editor session takes the next ticket, so a result
  // that lands after the user moved on can tell it is no longer the current one. A guard
  // rather than a disabled picker: a slow upload should not freeze the swatches behind it.
  const ticket = useRef(0);
  const claim = () => {
    ticket.current += 1;
    setUploading(false);
    return ticket.current;
  };

  const pick = (next: CoverChange) => {
    claim();
    onChange(next);
    setOpen(false);
  };

  /** The frame aspect to open the editor with: the live band, guarded against an unmeasurable one. */
  const currentAspect = () => {
    const measured = measureBandAspect();
    return Number.isFinite(measured) && measured > 0 ? measured : COVER_BAND_ASPECT_FALLBACK;
  };

  /**
   * A cover upload or metadata write that failed after the popover already closed. The toast
   * fires immediately, because without one the action reads as a click that did nothing; the
   * latch is kept only so reopening the popover still explains why.
   */
  const fail = () => {
    setProblem('CoverUploadFailed');
    toast.warning(nt('CoverUploadFailed'));
  };

  async function openUpload() {
    setOpen(false);
    const mine = claim();
    setProblem(null);

    const result = await editImage({
      title: nt('CoverEditorTitle'),
      confirm: nt('CoverEditorSetConfirm'),
      aspect: currentAspect(),
    });
    if (mine !== ticket.current || !result?.file) return;

    setUploading(true);
    try {
      const uploaded = await uploadCover(result.file);
      if (mine !== ticket.current) return;
      pick({ cover: uploaded, coverCrop: storedCrop(result.crop) });
    } catch {
      if (mine !== ticket.current) return;
      setUploading(false);
      fail();
    }
  }

  async function openReposition() {
    const path = customCoverRequestPath(token);
    if (!path) return;
    setOpen(false);
    const mine = claim();
    setProblem(null);

    // The dialog has nothing to show until these bytes arrive, so the fetch is its own busy
    // leg: without it, closing the popover and the dialog opening leave a gap with no signal
    // in between, which reads as a click that did nothing.
    setUploading(true);
    let src: string;
    try {
      src = await fetchAssetBlobUrl(path);
    } catch {
      if (mine === ticket.current) {
        setUploading(false);
        fail();
      }
      return;
    }
    if (mine !== ticket.current) {
      URL.revokeObjectURL(src);
      return;
    }
    setUploading(false);

    try {
      const result = await editImage({
        src,
        crop: parseCoverCrop(coverCrop),
        aspect: currentAspect(),
        title: nt('CoverEditorTitle'),
        confirm: nt('CoverEditorSaveConfirm'),
      });
      if (mine !== ticket.current || !result) return;

      if (result.file) {
        setUploading(true);
        const uploaded = await uploadCover(result.file);
        if (mine !== ticket.current) return;
        pick({ cover: uploaded, coverCrop: storedCrop(result.crop) });
      } else {
        pick({ cover: token, coverCrop: storedCrop(result.crop) });
      }
    } catch {
      if (mine !== ticket.current) return;
      setUploading(false);
      fail();
    } finally {
      URL.revokeObjectURL(src);
    }
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="animate-pop-in z-[145] w-[256px] rounded-xl bg-canvas p-2 shadow-pop focus:outline-none"
        >
          <div role="radiogroup" aria-label={nt('CoverPresets')} className="grid grid-cols-3 gap-1.5 p-0.5">
            {NOTE_COVERS.map((cover, i) => {
              const selected = cover.token === token;
              return (
                <button
                  key={cover.token}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={nt(cover.labelKey)}
                  tabIndex={selected || (!NOTE_COVERS.some((c) => c.token === token) && i === 0) ? 0 : -1}
                  onClick={() => pick({ cover: cover.token, coverCrop: null })}
                  onKeyDown={(e) => moveSwatchFocus(e)}
                  style={{ background: cover.css }}
                  className={cn(
                    'relative grid h-[46px] place-items-center rounded-lg text-[var(--swatch-check)] transition-[transform,box-shadow] duration-[var(--duration-fast)] ease-[var(--ease-out)] hover:scale-[1.03]',
                    PRESS,
                    FOCUS,
                    selected ? '[box-shadow:var(--swatch-shadow-selected)]' : '[box-shadow:var(--swatch-shadow)]',
                  )}
                >
                  {selected ? <AppIcon name="check" size={16} className="[filter:var(--swatch-check-shadow)]" /> : null}
                </button>
              );
            })}
          </div>
          <div className="mt-2 border-t border-line-soft pt-1.5">
            <button type="button" disabled={uploading} onClick={() => void openUpload()} className={COVER_ROW}>
              <AppIcon
                name={uploading ? 'loader-circle' : 'upload'}
                size={15}
                className={cn('text-ink-3', uploading && 'animate-spin')}
              />
              {nt('UploadCover')}
            </button>
            {isCustomCover(token) ? (
              <button type="button" disabled={uploading} onClick={() => void openReposition()} className={COVER_ROW}>
                <AppIcon name="crop" size={15} className="text-ink-3" />
                {nt('RepositionCover')}
              </button>
            ) : null}
            {token ? (
              <button
                type="button"
                disabled={uploading}
                onClick={() => pick({ cover: null, coverCrop: null })}
                className={cn(COVER_ROW, 'hover:bg-danger-wash hover:text-danger')}
              >
                <AppIcon name="trash-2" size={15} className="text-ink-3" />
                {nt('RemoveCover')}
              </button>
            ) : null}
            {problem === null ? null : (
              <p role="alert" className="mt-1 flex items-start gap-1.5 px-2 py-1 text-[12px] leading-snug text-danger">
                <AppIcon name="circle-alert" size={13} className="mt-px shrink-0" />
                {nt(problem)}
              </p>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const COVER_ROW = cn(
  'flex h-[30px] w-full items-center gap-2.5 rounded-md px-2 text-left text-[13.5px] text-ink-2 transition-colors duration-[var(--duration-instant)] hover:bg-frame-hover hover:text-ink disabled:pointer-events-none disabled:opacity-45',
  FOCUS,
);
