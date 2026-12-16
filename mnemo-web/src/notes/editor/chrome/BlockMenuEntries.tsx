import type { EditorView } from 'prosemirror-view';

import { MenuCheckItem, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSubMenu } from '@/components/ui/menu';

import { getBlockSelection } from '../../selection/block-selection-plugin';
import {
  radioValue,
  type BlockMenuAction,
  type BlockMenuChoice,
  type BlockMenuEntry,
  type BlockMenuRequest,
  type BlockMenuSeparator,
  type BlockMenuVerb,
} from './block-menu-items';
import { useBlockKeyHints } from './useBlockKeyHints';

export function BlockMenuEntries({
  entries,
  view,
  onVerb,
  onAction,
  onRequest,
}: {
  entries: readonly BlockMenuEntry[];
  view: EditorView;
  onVerb: (verb: BlockMenuVerb) => void;
  onAction: (action: BlockMenuAction) => void;
  onRequest: (entry: BlockMenuRequest) => void;
}) {
  const hintFor = useBlockKeyHints();

  const renderVerb = (verb: BlockMenuVerb) =>
    verb.checked !== undefined ? (
      <MenuRadioItem key={verb.id} value={verb.id} icon={verb.icon} disabled={verb.disabled} onSelect={() => onVerb(verb)}>
        {verb.label}
      </MenuRadioItem>
    ) : (
      <MenuItem
        key={verb.id}
        icon={verb.icon}
        danger={verb.danger}
        disabled={verb.disabled}
        hint={verb.disabled ? undefined : hintFor(verb.id, getBlockSelection(view.state).selected.size > 0)}
        onSelect={() => onVerb(verb)}
      >
        {verb.label}
      </MenuItem>
    );

  const renderAction = (action: BlockMenuAction) =>
    action.checked === undefined ? (
      <MenuItem
        key={action.id}
        icon={action.icon}
        danger={action.danger}
        disabled={action.disabled}
        onSelect={() => onAction(action)}
      >
        {action.label}
      </MenuItem>
    ) : (
      <MenuCheckItem
        key={action.id}
        checked={action.checked}
        icon={action.icon}
        disabled={action.disabled}
        onSelect={() => onAction(action)}
      >
        {action.label}
      </MenuCheckItem>
    );

  const renderChoice = (choice: BlockMenuChoice | BlockMenuSeparator) =>
    choice.kind === 'separator' ? (
      <MenuSeparator key={choice.id} />
    ) : choice.kind === 'verb' ? (
      renderVerb(choice)
    ) : (
      renderAction(choice)
    );

  const renderSubmenuItems = (items: readonly (BlockMenuChoice | BlockMenuSeparator)[]) => {
    const value = radioValue(items);
    if (value === null) return items.map(renderChoice);
    // Selecting a row runs its verb, which changes the block, so the group itself ignores the change.
    return (
      <MenuRadioGroup value={value} onValueChange={() => undefined}>
        {items.map(renderChoice)}
      </MenuRadioGroup>
    );
  };

  return (
    <>
      {entries.map((entry) => {
            switch (entry.kind) {
              case 'separator':
                return <MenuSeparator key={entry.id} />;
              case 'submenu':
                return (
                  <MenuSubMenu key={entry.id} label={entry.label} icon={entry.icon}>
                    {renderSubmenuItems(entry.items)}
                  </MenuSubMenu>
                );
              case 'request':
                return (
                  <MenuItem key={entry.id} icon={entry.icon} onSelect={() => onRequest(entry)}>
                    {entry.label}
                  </MenuItem>
                );
              case 'verb':
                return renderVerb(entry);
              case 'action':
                return renderAction(entry);
            }
            // Fails the build for an entry kind with no case above.
            const unhandled: never = entry;
            throw new Error(`[notes] no renderer for block menu entry ${JSON.stringify(unhandled)}`);
          })}
    </>
  );
}
