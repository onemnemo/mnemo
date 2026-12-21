import {
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { Slot } from 'radix-ui';

import {
  ContextMenu,
  ContextMenuCheckItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSubMenu,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import type { TranslateFn } from '@/i18n/types';
import { useT } from '@/i18n/useT';

import { issueAtSelection, markUnder, type ProofingActions } from '../../proofing/proofing-actions';
import type { LocatedIssue } from '../../proofing/proofing-plugin';
import { SpellingMenuRows } from '../../proofing/SpellingMenuRows';
import { useSpellingSuggestions } from '../../proofing/useSpellingSuggestions';
import { getBlockSelection } from '../../selection/block-selection-plugin';
import { captionRevealFor } from '../blocks/image-caption-reveal';
import { deepestBlockAt } from '../pipeline/block-locate';
import type { BlockRegistry } from '../registry/build';
import type { EditorServices } from '../registry/types';
import { resolveServices } from '../view/nodeviews';
import { locateBlock } from './block-commands';
import {
  blockMenuItems,
  runBlockAction,
  radioValue,
  runBlockRequest,
  runBlockVerb,
  type BlockMenuAction,
  type BlockMenuChoice,
  type BlockMenuEntry,
  type BlockMenuRequest,
  type BlockMenuSeparator,
  type BlockMenuVerb,
} from './block-menu-items';
import { imageMenuItems } from './image-menu-items';
import { takeImagePress, type ImagePress } from './image-press';
import { Announcer } from './Announcer';
import { useAnnouncer } from './useAnnouncer';
import { useBlockKeyHints } from './useBlockKeyHints';
import { canPasteFromMenu, hasClipboardSelection, runClipboardVerb, runPasteVerb } from './selection-clipboard';

// The offer is taken on pointerdown since Chromium moves the caret before the menu opens.

// The trigger marks its child as open or closed. Styles match on that mark, so the browser would restyle every block each time the menu opens.
function EditorSurface({ 'data-state': _, ...props }: ComponentProps<typeof Slot.Root> & { 'data-state'?: string }) {
  return <Slot.Root {...props} />;
}

interface MenuSnapshot {
  readonly text: { readonly live: boolean } | null;
  readonly paste: boolean;
  readonly blocks: readonly BlockMenuEntry[];
  readonly target: { pos: number; sid: string } | null;
  readonly spelling: LocatedIssue | null;
}

/** Re-located so a stale press cannot name another block. */
function pressedBlock(
  state: EditorState,
  registry: BlockRegistry,
  press: ImagePress | null,
): { pos: number; node: PMNode } | null {
  if (!press) return null;
  const located = locateBlock(state, registry, press.pos, press.sid);
  return located ? { pos: located.pos, node: located.node } : null;
}

function blockSnapshot(
  view: EditorView,
  registry: BlockRegistry,
  services: EditorServices,
  t: TranslateFn,
  located: { pos: number; node: PMNode },
): MenuSnapshot {
  const state = view.state;
  const sid = String(located.node.attrs.sid ?? '');
  const location = locateBlock(state, registry, located.pos, sid);
  const isImage = located.node.type.name === 'image';
  const blocks = isImage
    ? imageMenuItems({
        view,
        registry,
        node: located.node,
        location,
        services,
        t,
        caption: captionRevealFor(view, sid),
      })
    : blockMenuItems({ state, registry, node: located.node, location, t });
  // A picture's press selects nothing so paste is left off there.
  return { text: null, paste: !isImage && canPasteFromMenu(), blocks, target: { pos: located.pos, sid }, spelling: null };
}

function snapshotAt(
  view: EditorView,
  registry: BlockRegistry,
  services: EditorServices,
  t: TranslateFn,
  coords: { left: number; top: number } | null,
  press: ImagePress | null,
  spelling: LocatedIssue | null,
): MenuSnapshot | null {
  const state = view.state;

  // A press on a picture answers alone since it names its own block.
  const pressed = pressedBlock(state, registry, press);
  if (pressed) return blockSnapshot(view, registry, services, t, pressed);

  if (getBlockSelection(state).selected.size > 0) {
    // A click between blocks or in the margin falls back to the caret's block.
    const located = deepestBlockAt(
      state.doc,
      registry,
      (coords ? view.posAtCoords(coords)?.pos : undefined) ?? state.selection.head,
    );
    if (!located) return null;
    return blockSnapshot(view, registry, services, t, located);
  }

  const paste = canPasteFromMenu();
  const base = { paste, blocks: [], target: null, spelling };
  if (hasClipboardSelection(state)) return { ...base, text: { live: true } };
  // A caret can only paste so with no paste and no fixes the press opens nothing.
  return paste || spelling ? { ...base, text: { live: false } } : null;
}

export function EditorContextMenu({
  view,
  registry,
  services,
  proofing = null,
  children,
}: {
  view: EditorView | null;
  registry: BlockRegistry;
  services?: Partial<EditorServices>;
  proofing?: ProofingActions | null;
  children: ReactNode;
}) {
  const t = useT();
  const hintFor = useBlockKeyHints();
  const { message, announce } = useAnnouncer();
  const [snapshot, setSnapshot] = useState<MenuSnapshot | null>(null);
  // A keyboard request has no press to read.
  const pressed = useRef(false);
  const byKeyboard = useRef(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const spelling = snapshot?.spelling ?? null;
  const spellingState = useSpellingSuggestions(spelling?.issue ?? null, proofing, contentRef, byKeyboard, snapshot);

  const snapshotFor = (
    coords: { left: number; top: number } | null,
    press: ImagePress | null,
    word: LocatedIssue | null,
  ) => (view ? snapshotAt(view, registry, resolveServices(services), t, coords, press, word) : null);

  const onPointerDown = (event: ReactPointerEvent) => {
    // Taken on every press. A stale press from a left click then cannot answer for a later right click.
    const press = takeImagePress();
    pressed.current = event.button === 2;
    if (!pressed.current) return;
    const marked = proofing && view ? (markUnder(view, event.target)?.located ?? null) : null;
    setSnapshot(snapshotFor({ left: event.clientX, top: event.clientY }, press, marked));
  };

  const onContextMenu = (event: ReactMouseEvent) => {
    const fromPress = pressed.current;
    pressed.current = false;
    byKeyboard.current = !fromPress;
    const offer = fromPress ? snapshot : snapshotFor(null, null, proofing && view ? issueAtSelection(view) : null);
    if (!fromPress) setSnapshot(offer);
    // Radix opens on this event unless it is prevented. An empty offer therefore stays shut.
    if (offer === null) event.preventDefault();
  };

  const run = (verb: BlockMenuVerb) => {
    if (!view || !snapshot?.target) return;
    runBlockVerb(view, registry, snapshot.target, verb, () => {
      if (verb.announce !== null) announce(verb.announce);
    });
  };

  const act = (action: BlockMenuAction) => {
    if (!view || !snapshot?.target) return;
    runBlockAction(view, registry, snapshot.target, action);
  };

  const raise = (entry: BlockMenuRequest) => {
    if (!snapshot?.target) return;
    runBlockRequest(snapshot.target, entry);
  };

  const chooseSuggestion = (replacement: string) => {
    if (spelling) proofing?.apply(spelling.issue, replacement);
  };

  const resolveWord = (work: (issue: LocatedIssue['issue']) => Promise<void>) => {
    if (!spelling) return;
    // The word stays marked when the write fails. The user can then see the failure.
    work(spelling.issue).catch(() => undefined);
  };

  const renderVerb = (verb: BlockMenuVerb) =>
    verb.checked !== undefined ? (
      <ContextMenuRadioItem key={verb.id} value={verb.id} icon={verb.icon} disabled={verb.disabled} onSelect={() => run(verb)}>
        {verb.label}
      </ContextMenuRadioItem>
    ) : (
      <ContextMenuItem
        key={verb.id}
        icon={verb.icon}
        danger={verb.danger}
        disabled={verb.disabled}
        hint={verb.disabled || !view ? undefined : hintFor(verb.id, getBlockSelection(view.state).selected.size > 0)}
        onSelect={() => run(verb)}
      >
        {verb.label}
      </ContextMenuItem>
    );

  const renderAction = (action: BlockMenuAction) =>
    action.checked === undefined ? (
      <ContextMenuItem
        key={action.id}
        icon={action.icon}
        danger={action.danger}
        disabled={action.disabled}
        onSelect={() => act(action)}
      >
        {action.label}
      </ContextMenuItem>
    ) : (
      <ContextMenuCheckItem
        key={action.id}
        checked={action.checked}
        icon={action.icon}
        disabled={action.disabled}
        onSelect={() => act(action)}
      >
        {action.label}
      </ContextMenuCheckItem>
    );

  const renderChoice = (choice: BlockMenuChoice | BlockMenuSeparator) =>
    choice.kind === 'separator' ? (
      <ContextMenuSeparator key={choice.id} />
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
      <ContextMenuRadioGroup value={value} onValueChange={() => undefined}>
        {items.map(renderChoice)}
      </ContextMenuRadioGroup>
    );
  };

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild onPointerDown={onPointerDown} onContextMenu={onContextMenu}>
          <EditorSurface>{children}</EditorSurface>
        </ContextMenuTrigger>
        <ContextMenuContent contentRef={contentRef}>
          {spelling && proofing ? (
            <>
              <SpellingMenuRows
                state={spellingState}
                onChoose={chooseSuggestion}
                onAdd={() => resolveWord((issue) => proofing.addToDictionary(issue))}
                onIgnore={() => resolveWord((issue) => proofing.ignoreInNote(issue))}
              />
            </>
          ) : null}
          {snapshot?.text && view ? (
            <>
              <ContextMenuItem
                icon="scissors"
                disabled={!snapshot.text.live}
                onSelect={() => runClipboardVerb(view, 'cut')}
              >
                {t('Common', 'Cut')}
              </ContextMenuItem>
              <ContextMenuItem
                icon="copy"
                disabled={!snapshot.text.live}
                onSelect={() => runClipboardVerb(view, 'copy')}
              >
                {t('Common', 'Copy')}
              </ContextMenuItem>
            </>
          ) : null}
          {snapshot?.paste && view ? (
            <ContextMenuItem icon="clipboard-paste" onSelect={() => void runPasteVerb(view)}>
              {t('Common', 'Paste')}
            </ContextMenuItem>
          ) : null}
          {snapshot?.paste && snapshot.blocks.length > 0 ? <ContextMenuSeparator /> : null}
          {snapshot?.blocks.map((entry) => {
            switch (entry.kind) {
              case 'separator':
                return <ContextMenuSeparator key={entry.id} />;
              case 'submenu':
                return (
                  <ContextMenuSubMenu key={entry.id} label={entry.label} icon={entry.icon}>
                    {renderSubmenuItems(entry.items)}
                  </ContextMenuSubMenu>
                );
              case 'request':
                return (
                  <ContextMenuItem key={entry.id} icon={entry.icon} onSelect={() => raise(entry)}>
                    {entry.label}
                  </ContextMenuItem>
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
        </ContextMenuContent>
      </ContextMenu>
      <Announcer message={message} />
    </>
  );
}
