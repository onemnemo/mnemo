import { useRef } from 'react';

import { navigate } from '@/app/router';
import { MenuCheckItem, MenuContent, MenuItem, MenuSubMenu } from '@/components/ui/menu';
import { useT } from '@/i18n/useT';
import { useNotesQuery } from '@/notes/api';

import { hasTag } from './tag-model';
import { pickedHue, setTagColour, TAG_SWATCHES, useTagColours } from './tag-colours';

/** The menu behind a page tag. It lives inside a Menu root, so arrow keys, typeahead and Escape come with it. */
export function TagMenu({
  tag,
  onRename,
  onRemove,
}: {
  tag: string;
  onRename: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);
  const notes = useNotesQuery();
  const colours = useTagColours();
  const picked = pickedHue(tag, colours);
  const renaming = useRef(false);
  const pages = (notes.data ?? []).filter((note) => hasTag(note, tag));

  return (
    <MenuContent
      opensDialog={() => {
        const rename = renaming.current;
        renaming.current = false;
        return rename;
      }}
      className="w-56"
    >
      <MenuSubMenu label={nt('TagColour')} icon="palette">
        {TAG_SWATCHES.map(({ hue, nameKey }) => (
          <MenuCheckItem
            key={hue}
            checked={picked === hue}
            onSelect={() => setTagColour(tag, picked === hue ? null : hue)}
            leading={<span className="size-3.5 rounded-full" style={{ background: `oklch(0.7 0.14 ${hue})` }} />}
          >
            {nt(nameKey)}
          </MenuCheckItem>
        ))}
      </MenuSubMenu>
      <MenuItem
        icon="pencil"
        onSelect={() => {
          renaming.current = true;
          onRename();
        }}
      >
        {nt('TagRename')}
      </MenuItem>
      <MenuSubMenu label={nt('TagPages')} icon="file-text" hint={String(pages.length)}>
        {pages.map((page) => (
          <MenuItem key={page.id} onSelect={() => navigate('notes', page.id)}>
            {page.title.trim() || nt('Untitled')}
          </MenuItem>
        ))}
      </MenuSubMenu>
      <MenuItem icon="trash-2" danger onSelect={onRemove}>
        {nt('TagRemove')}
      </MenuItem>
    </MenuContent>
  );
}
