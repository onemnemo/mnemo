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

const COVER_BAND_ASPECT_FALLBACK = 30 / 7;

export interface CoverChange {
  cover: string | null;
  coverCrop: string | null;
}

function storedCrop(crop: ImageCrop): string | null {
  return isWholeCrop(crop) ? null : serializeCoverCrop(crop);
}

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
  /** Read fresh on each call because the banner width changes with the layout. */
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

  // The latch clears on close and is keyed on `open` because the menu drives that prop.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) setProblem(null);
    wasOpen.current = open;
  }, [open]);

  // Each session takes a ticket so a stale result is detected as no longer current.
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

  const currentAspect = () => {
    const measured = measureBandAspect();
    return Number.isFinite(measured) && measured > 0 ? measured : COVER_BAND_ASPECT_FALLBACK;
  };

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

    // The fetch counts as busy because closing the popover would otherwise leave no signal.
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
          className="animate-pop-in z-[145] w-[256px] rounded-pop bg-surface-float p-2 shadow-pop focus:outline-none"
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
