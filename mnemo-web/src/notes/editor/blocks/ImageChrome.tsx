import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';

import { useLayoutEffect, useRef, useState } from 'react';

import { AppIcon } from '@/components/icon/AppIcon';
import { Menu, MenuCheckItem, MenuContent, MenuTrigger } from '@/components/ui/menu';
import { Tooltip } from '@/components/ui/tooltip/Tooltip';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/utils';

import { deleteBlock, locateBlock } from '../chrome/block-commands';
import { runBlockAction } from '../chrome/block-menu-items';
import { imageMenuItems } from '../chrome/image-menu-items';
import type { BlockRegistry } from '../registry/build';
import type { EditorServices } from '../registry/types';
import { imageAlignOf } from './image-attrs';
import { captionRevealFor } from './image-caption-reveal';

/** Mounted through the NodeView portal bridge so it renders with the app's React tree. */

const PILL_BUTTON =
  'grid size-7 place-items-center rounded-md text-ink-2 transition-colors duration-[var(--duration-fast)] hover:bg-frame-hover hover:text-ink aria-expanded:bg-frame-hover aria-expanded:text-ink';

const ALIGN_BUTTONS = [
  { id: 'left', key: 'ImageAlignLeftTooltip', icon: 'align-left' },
  { id: 'center', key: 'ImageAlignCenterTooltip', icon: 'align-center' },
  { id: 'right', key: 'ImageAlignRightTooltip', icon: 'align-right' },
] as const;

// The toolbar must fit inside the picture. A narrower picture gets one alignment menu. A very narrow one gets only
// align and delete.
const COMPACT_BELOW = 260;
const MINIMAL_BELOW = 180;
const HIDDEN_BELOW = 100;

export interface ImageChromeProps {
  view: EditorView;
  registry: BlockRegistry;
  services: EditorServices;
  /** The image block as the view last saw it. */
  node: PMNode;
  getPos: () => number | undefined;
  onAlign: (align: string) => void;
}

export function ImageChrome({ view, registry, services, node, getPos, onAlign }: ImageChromeProps) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const [frameWidth, setFrameWidth] = useState(0);

  const align = imageAlignOf(node);
  const sid = String(node.attrs.sid ?? '');

  useLayoutEffect(() => {
    const frame = root.current?.closest<HTMLElement>('.notes-image-frame');
    if (!frame || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      setFrameWidth(frame.clientWidth);
    });
    observer.observe(frame);
    setFrameWidth(frame.clientWidth);
    return () => {
      observer.disconnect();
    };
  }, []);

  const locate = () => {
    const pos = getPos();
    return pos !== undefined ? locateBlock(view.state, registry, pos, sid) : null;
  };

  // Built on press only. Building the menu rows measures the column and every picture would pay for that read.
  const runMenuAction = (id: string) => {
    const location = locate();
    if (!location) return;
    const entries = imageMenuItems({
      view,
      registry,
      node: location.node,
      location,
      services,
      t,
      caption: captionRevealFor(view, sid),
    });
    const entry = entries.find((candidate) => candidate.kind === 'action' && candidate.id === id);
    if (entry?.kind !== 'action' || entry.disabled) return;
    runBlockAction(view, registry, { pos: location.pos, sid }, entry);
  };

  // Deletes only this picture. The menu's Delete would remove more when a block selection surrounds it.
  const deleteThis = () => {
    const location = locate();
    const tr = location ? deleteBlock(view.state, location) : null;
    if (tr) view.dispatch(tr.scrollIntoView());
  };

  const actions = [
    { id: 'crop', key: 'ImageCrop', icon: 'crop', run: () => runMenuAction('image.crop') },
    { id: 'caption', key: 'ImageFlyoutCaption', icon: 'captions', run: () => captionRevealFor(view, sid)?.open() },
    { id: 'download', key: 'ImageDownload', icon: 'download', run: () => runMenuAction('image.download') },
  ] as const;

  const button = (key: string, icon: string, run: () => void) => (
    <Tooltip key={key} label={t('NotesEditor', key)} side="bottom">
      <button
        type="button"
        // Not a tab stop because the pointer already reaches these. The keyboard has the context menu.
        tabIndex={-1}
        aria-label={t('NotesEditor', key)}
        className={PILL_BUTTON}
        onClick={run}
      >
        <AppIcon name={icon} size={16} />
      </button>
    </Tooltip>
  );

  const compact = frameWidth > 0 && frameWidth < COMPACT_BELOW;
  const minimal = frameWidth > 0 && frameWidth < MINIMAL_BELOW;
  const hidden = frameWidth > 0 && frameWidth < HIDDEN_BELOW;
  const current = ALIGN_BUTTONS.find((entry) => entry.id === align) ?? ALIGN_BUTTONS[0];

  const alignMenu = (
    <Menu>
      <Tooltip label={t('NotesEditor', 'ImageAlign')} side="bottom">
        <MenuTrigger asChild>
          <button type="button" tabIndex={-1} aria-label={t('NotesEditor', 'ImageAlign')} className={PILL_BUTTON}>
            <AppIcon name={current.icon} size={16} />
          </button>
        </MenuTrigger>
      </Tooltip>
      <MenuContent align="start">
        {ALIGN_BUTTONS.map((entry) => (
          <MenuCheckItem
            key={entry.id}
            checked={align === entry.id}
            icon={entry.icon}
            onSelect={() => {
              onAlign(entry.id);
            }}
          >
            {t('NotesEditor', entry.key)}
          </MenuCheckItem>
        ))}
      </MenuContent>
    </Menu>
  );

  return (
    <div
      ref={root}
      contentEditable={false}
      suppressContentEditableWarning
      hidden={hidden}
      className="flex items-center gap-px rounded-pop bg-surface-float p-[3px] shadow-pop"
      // Keeps the caret where it was and stops ProseMirror reading the press as a click.
      onMouseDown={(event) => {
        event.preventDefault();
      }}
    >
      {compact ? (
        alignMenu
      ) : (
        <>
          {ALIGN_BUTTONS.map((entry) => (
            <Tooltip key={entry.id} label={t('NotesEditor', entry.key)} side="bottom">
              <button
                type="button"
                tabIndex={-1}
                aria-label={t('NotesEditor', entry.key)}
                aria-pressed={align === entry.id}
                className={cn(PILL_BUTTON, align === entry.id && 'bg-frame-hover text-ink')}
                onClick={() => {
                  onAlign(entry.id);
                }}
              >
                <AppIcon name={entry.icon} size={16} />
              </button>
            </Tooltip>
          ))}
        </>
      )}
      <span aria-hidden className="mx-[3px] h-4 w-px bg-line-soft" />
      {!minimal && (
        <>
          {actions.map((action) => button(action.key, action.icon, action.run))}
          <span aria-hidden className="mx-[3px] h-4 w-px bg-line-soft" />
        </>
      )}
      {button('ImageFlyoutDelete', 'common/trash', deleteThis)}
    </div>
  );
}
