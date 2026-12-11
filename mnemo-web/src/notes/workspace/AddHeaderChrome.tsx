import { useEffect, useState, type RefObject } from 'react';

import { EmojiPickerPopover } from '@/components/emoji/EmojiPickerPopover';
import { AppIcon } from '@/components/icon/AppIcon';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/utils';

import { CoverPicker, type CoverChange } from './CoverPicker';
import { hasCover } from './covers';

const CHROME_BUTTON =
  'flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[13px] text-ink-3 hover:bg-frame-hover hover:text-ink';

// A :hover rule on the pane would restyle every block of the note each time the pointer enters or leaves it.
function usePointerInside(ref: RefObject<HTMLElement | null>): boolean {
  const [inside, setInside] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // A note opened under a still pointer gets no enter event.
    setInside(el.matches(':hover'));
    const onEnter = () => setInside(true);
    const onLeave = () => setInside(false);
    el.addEventListener('pointerenter', onEnter);
    el.addEventListener('pointerleave', onLeave);
    return () => {
      el.removeEventListener('pointerenter', onEnter);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, [ref]);
  return inside;
}

export function AddHeaderChrome({
  paneRef,
  cover,
  coverCrop,
  hasIcon,
  onCover,
  onIcon,
  measureBandAspect,
}: {
  /** The buttons show while the pointer is over one of these elements. */
  paneRef: RefObject<HTMLElement | null>;
  cover: string | null;
  coverCrop: string | null;
  hasIcon: boolean;
  onCover: (next: CoverChange) => void;
  onIcon: (next: string | null) => void;
  /** Read fresh on each call because the banner width changes with the layout. */
  measureBandAspect: () => number;
}) {
  const t = useT();
  const nt = (key: string) => t('Notes', key);
  const coverSet = hasCover(cover);
  const paneHovered = usePointerInside(paneRef);

  return (
    <div
      className={cn(
        'mt-3 flex h-7 items-center gap-1 transition-opacity duration-150 hover:opacity-100 has-[button:focus-visible]:opacity-100',
        paneHovered ? 'opacity-100' : 'opacity-0',
      )}
    >
      <EmojiPickerPopover value={null} label={nt('AddIcon')} onChange={onIcon}>
        <button type="button" className={CHROME_BUTTON}>
          <AppIcon name="notes/emoji" size={14} />
          {hasIcon ? nt('ChangeIcon') : nt('AddIcon')}
        </button>
      </EmojiPickerPopover>
      <CoverPicker token={cover} coverCrop={coverCrop} measureBandAspect={measureBandAspect} onChange={onCover}>
        <button type="button" className={CHROME_BUTTON}>
          <AppIcon name="common/image" size={14} />
          {coverSet ? nt('ChangeCover') : nt('AddCover')}
        </button>
      </CoverPicker>
    </div>
  );
}
