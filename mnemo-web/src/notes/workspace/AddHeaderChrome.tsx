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
function usePointerInside(refs: readonly RefObject<HTMLElement | null>[]): boolean {
  const [inside, setInside] = useState(false);
  useEffect(() => {
    const els = refs.map((ref) => ref.current).filter((el): el is HTMLElement => el !== null);
    if (els.length === 0) return;
    // A note opened under a still pointer gets no enter event.
    const update = () => setInside(els.some((el) => el.matches(':hover')));
    update();
    for (const el of els) {
      el.addEventListener('pointerenter', update);
      el.addEventListener('pointerleave', update);
    }
    return () => {
      for (const el of els) {
        el.removeEventListener('pointerenter', update);
        el.removeEventListener('pointerleave', update);
      }
    };
  }, [refs]);
  return inside;
}

export function AddHeaderChrome({
  headRefs,
  cover,
  coverCrop,
  icon,
  onCover,
  onIcon,
  measureBandAspect,
}: {
  /** The buttons show while the pointer is over one of these elements. */
  headRefs: readonly RefObject<HTMLElement | null>[];
  cover: string | null;
  coverCrop: string | null;
  icon: string | null;
  onCover: (next: CoverChange) => void;
  onIcon: (next: string | null) => void;
  /** Read fresh on each call because the banner width changes with the layout. */
  measureBandAspect: () => number;
}) {
  const t = useT();
  const nt = (key: string) => t('Notes', key);
  const coverSet = hasCover(cover);
  const headHovered = usePointerInside(headRefs);

  return (
    <div
      className={cn(
        'mt-3 flex h-7 items-center gap-1 transition-opacity duration-150 hover:opacity-100 has-[button:focus-visible]:opacity-100 has-[[data-state=open]]:opacity-100',
        headHovered ? 'opacity-100' : 'opacity-0',
      )}
    >
      <EmojiPickerPopover value={icon || null} label={nt('AddIcon')} onChange={onIcon}>
        <button type="button" className={CHROME_BUTTON}>
          <AppIcon name="notes/emoji" size={14} />
          {icon ? nt('ChangeIcon') : nt('AddIcon')}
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
