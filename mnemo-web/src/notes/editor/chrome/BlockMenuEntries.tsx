import type { EditorView } from 'prosemirror-view';

import { MenuCheckItem, MenuItem, MenuSeparator, MenuSubMenu } from '@/components/ui/menu';

import { getBlockSelection } from '../../selection/block-selection-plugin';
import type {
  BlockMenuAction,
  BlockMenuChoice,
  BlockMenuEntry,
  BlockMenuRequest,
  BlockMenuVerb,
} from './block-menu-items';
import { useBlockKeyHints } from './useBlockKeyHints';

/** The rows of the block menu, drawn for whichever menu primitive the gutter opens. */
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

  const renderVerb = (verb: BlockMenuVerb) => (
    <MenuItem
      key={verb.id}
      icon={verb.icon}
      danger={verb.danger}
      emphasis={verb.emphasis}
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

  const renderChoice = (choice: BlockMenuChoice) =>
    choice.kind === 'verb' ? renderVerb(choice) : renderAction(choice);

  return (
    <>
      {entries.map((entry) => {
            switch (entry.kind) {
              case 'separator':
                return <MenuSeparator key={entry.id} />;
              case 'submenu':
                return (
                  <MenuSubMenu key={entry.id} label={entry.label} icon={entry.icon}>
                    {entry.items.map(renderChoice)}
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
            // A new entry kind with no case above would render as undefined, which
            // React rejects with an error naming this component rather than the
            // row. The annotation makes it a build failure instead.
            const unhandled: never = entry;
            throw new Error(`[notes] no renderer for block menu entry ${JSON.stringify(unhandled)}`);
          })}
    </>
  );
}
