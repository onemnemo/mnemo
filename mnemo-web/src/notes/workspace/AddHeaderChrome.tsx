import { EmojiPickerPopover } from '@/components/emoji/EmojiPickerPopover';
import { AppIcon } from '@/components/icon/AppIcon';
import { useT } from '@/i18n/useT';

import { CoverPicker, type CoverChange } from './CoverPicker';
import { hasCover } from './covers';

const CHROME_BUTTON =
  'flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[13px] text-ink-3 hover:bg-frame-hover hover:text-ink';

/**
 * The header affordances, between the page icon and the title: the icon and the
 * cover are both set, changed and cleared from here, in one row that reads the
 * same whether or not either is present. Revealed on pane hover, so a note being
 * read carries no permanent chrome.
 */
export function AddHeaderChrome({
  cover,
  coverCrop,
  hasIcon,
  onCover,
  onIcon,
  measureBandAspect,
}: {
  cover: string | null;
  coverCrop: string | null;
  hasIcon: boolean;
  onCover: (next: CoverChange) => void;
  onIcon: (next: string | null) => void;
  /** The banner's live width over its fixed height, read fresh each time the editor opens. */
  measureBandAspect: () => number;
}) {
  const t = useT();
  const nt = (key: string) => t('Notes', key);
  const coverSet = hasCover(cover);

  return (
    <div className="mt-3 flex h-7 items-center gap-1 opacity-0 transition-opacity duration-150 hover:opacity-100 has-[button:focus-visible]:opacity-100 group-hover/pane:opacity-100">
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
