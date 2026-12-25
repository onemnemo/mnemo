import { useEffect, useState } from 'react';

import { navigate } from '@/app/router';
import { tabs } from '@/app/tabs/store';
import { EmojiPickerPopover } from '@/components/emoji/EmojiPickerPopover';
import { AppIcon } from '@/components/icon/AppIcon';
import { barIconButton } from '@/components/shell/pagebar/bar-button';
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSubMenu,
  MenuTrigger,
} from '@/components/ui/menu';
import { useRowTitle } from '@/databases/use-row-title';
import { tPlural } from '@/i18n/plural';
import { useDateTimeFormat } from '@/i18n/date-time';
import { useT } from '@/i18n/useT';
import { dialog } from '@/stores/dialog';
import { useSettingsStore } from '@/settings/store';
import type { NoteSummaryDto } from '@/api/types';

import { useRenameNote, useUpdateNoteMetadata } from '../api';
import type { NoteMetadataPatch } from '../note-metadata';
import { useNoteVerbs } from '../useNoteVerbs';
import { requestTagPicker } from '../tags/tag-picker-request';
import { useNotePdf } from '../pdf/store';
import { hasCover } from './covers';
import { NoteLanguageMenu } from './NoteLanguageMenu';
import { ProofingIgnoresDialog } from './ProofingIgnoresDialog';
import { CoverPicker } from './CoverPicker';
import type { PageFill } from './page-fill';
import { EDITOR_WIDTH_KEY, useEditorMeasure, useEditorWidthOptions } from './useEditorMeasure';

export function PaneActions({
  note,
  wordCount,
  onMenuOpen,
  measureBandAspect,
  fill = null,
}: {
  note: NoteSummaryDto;
  wordCount: number;
  onMenuOpen?: () => void;
  /** Read fresh on each call because the banner width changes with the layout. */
  measureBandAspect: () => number;
  /** Null where the page of a database and a note would be equally wide, and on any other note. */
  fill?: PageFill | null;
}) {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);
  const updateNote = useUpdateNoteMetadata();
  const renameNote = useRenameNote();
  const renameRow = useRowTitle(note.databaseId ?? '');
  const openPdf = useNotePdf((state) => state.open);
  const formatDateTime = useDateTimeFormat();

  const setSetting = useSettingsStore((state) => state.setValue);
  const widthOptions = useEditorWidthOptions();
  const { value: width } = useEditorMeasure();

  // Radix closes a popover that opens while its menu is closing. The picker opens after the menu has closed. It is
  // kept in state because StrictMode runs the first effect twice.
  const [menuOpen, setMenuOpen] = useState(false);
  const [picker, setPicker] = useState<'icon' | 'cover' | null>(null);
  const [pending, setPending] = useState<'icon' | 'cover' | 'ignores' | 'tag' | null>(null);
  const [ignores, setIgnores] = useState(false);

  // A timer rather than an animation frame because frames stop while the window is not compositing.
  useEffect(() => {
    if (menuOpen || !pending) return;
    const timer = setTimeout(() => {
      if (pending === 'ignores') setIgnores(true);
      else if (pending === 'tag') requestTagPicker();
      else setPicker(pending);
      setPending(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [menuOpen, pending]);

  // The + beside the tags shows on hover. Touch screens add tags from this menu.
  const touch = typeof window !== 'undefined' && window.matchMedia?.('(any-pointer: coarse)').matches === true;
  const title = note.title.trim() || nt('Untitled');
  const editedAt = formatDateTime(note.modifiedAt);
  const overCover = hasCover(note.cover);
  const patch = (next: Pick<NoteMetadataPatch, 'emoji' | 'cover' | 'coverCrop'>) =>
    void updateNote.mutateAsync({ id: note.id, ...next });

  const rename = async () => {
    const next = await dialog.prompt({
      title: nt('Rename'),
      defaultValue: note.title,
      confirmLabel: t('Common', 'Save'),
      cancelLabel: t('Common', 'Cancel'),
    });
    if (next === null) return;
    const trimmed = next.trim();
    if (note.databaseId) {
      renameRow(note.id, note.title, trimmed);
      return;
    }
    if (!trimmed || trimmed === note.title.trim()) return;
    await renameNote.mutateAsync({ id: note.id, title: trimmed });
  };

  const verbs = useNoteVerbs({
    id: note.id,
    title,
    favourite: note.isFavorite,
    note,
    beforeDelete: () => tabs.forgetRoute(`notes/${note.id}`),
    deleteFailed: () => navigate('notes', note.id),
  });

  return (
    <div className="relative flex items-center gap-0.5">
      {fill ? (
        <button
          type="button"
          aria-label={nt('FullWidth')}
          title={fill.filled ? nt('NoteWidth') : nt('FullWidth')}
          aria-pressed={fill.filled}
          onClick={fill.toggle}
          className={barIconButton()}
        >
          <AppIcon name="notes/width" size={16} />
        </button>
      ) : null}
      <button
        type="button"
        aria-label={nt('Favourite')}
        title={note.isFavorite ? nt('Unfavourite') : nt('Favourite')}
        aria-pressed={note.isFavorite}
        onClick={verbs.favourite.run}
        className={barIconButton(note.isFavorite ? 'text-tone-amber hover:text-tone-amber' : undefined)}
      >
        <AppIcon name={note.isFavorite ? 'common/star-filled' : 'common/star'} size={16} />
      </button>
      <Menu
        open={menuOpen}
        onOpenChange={(open) => {
          if (open) onMenuOpen?.();
          setMenuOpen(open);
        }}
      >
        <MenuTrigger asChild>
          <button
            type="button"
            aria-label={nt('NoteActions')}
            title={nt('NoteActions')}
            className={barIconButton()}
          >
            <AppIcon name="common/ellipsis" size={16} />
          </button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem icon={verbs.favourite.icon} onSelect={verbs.favourite.run}>
            {verbs.favourite.label}
          </MenuItem>
          <MenuSeparator />
          <MenuItem icon="flyout/rename" onSelect={() => void rename()}>
            {nt('Rename')}
          </MenuItem>
          <MenuItem icon="notes/emoji" onSelect={() => setPending('icon')}>
            {note.emoji ? nt('ChangeIcon') : nt('AddIcon')}
          </MenuItem>
          <MenuItem icon="common/image" onSelect={() => setPending('cover')}>
            {overCover ? nt('ChangeCover') : nt('AddCover')}
          </MenuItem>
          {touch ? (
            <MenuItem icon="tag" onSelect={() => setPending('tag')}>
              {nt('AddTag')}
            </MenuItem>
          ) : null}
          <MenuItem icon={verbs.duplicate.icon} onSelect={verbs.duplicate.run}>
            {verbs.duplicate.label}
          </MenuItem>
          <MenuSeparator />
          {fill?.filled ? null : (
            <MenuSubMenu label={t('Settings', 'EditorWidth')} icon="notes/width">
              <MenuRadioGroup value={width} onValueChange={(next) => void setSetting(EDITOR_WIDTH_KEY, next)}>
                {widthOptions.map((option) => (
                  <MenuRadioItem key={option.value} value={option.value}>
                    {option.value}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuSubMenu>
          )}
          <NoteLanguageMenu noteId={note.id} onManageIgnores={() => setPending('ignores')} />
          <MenuSeparator />
          <MenuItem icon={verbs.export.icon} onSelect={verbs.export.run}>
            {verbs.export.label}
          </MenuItem>
          {/* A separate row because PDF is a page layout choice rather than an export format. */}
          <MenuItem icon="printer" onSelect={() => openPdf({ noteId: note.id, title })}>
            {nt('ToolbarExportPdf')}
          </MenuItem>
          <MenuSeparator />
          <MenuItem icon={verbs.remove.icon} danger onSelect={verbs.remove.run}>
            {verbs.remove.label}
          </MenuItem>
          <MenuSeparator />
          <div className="px-3 pb-1.5 pt-1 text-[12px] leading-5 text-ink-3" data-testid="note-menu-footer">
            <div>{nt('EditedFormat', { 0: editedAt })}</div>
            <div>{tPlural(t, 'Notes', 'WordCount', wordCount)}</div>
          </div>
        </MenuContent>
      </Menu>

      <EmojiPickerPopover
        value={note.emoji}
        label={nt('AddIcon')}
        onChange={(emoji) => patch({ emoji })}
        open={picker === 'icon'}
        onOpenChange={(open) => setPicker(open ? 'icon' : null)}
      >
        <span aria-hidden className="block size-0" />
      </EmojiPickerPopover>
      {/* Outside the menu because the menu unmounts its contents on close. */}
      {ignores && <ProofingIgnoresDialog noteId={note.id} onClose={() => setIgnores(false)} />}
      <CoverPicker
        token={note.cover}
        coverCrop={note.coverCrop}
        measureBandAspect={measureBandAspect}
        onChange={(next) => patch(next)}
        open={picker === 'cover'}
        onOpenChange={(open) => setPicker(open ? 'cover' : null)}
      >
        <span aria-hidden className="block size-0" />
      </CoverPicker>
    </div>
  );
}
