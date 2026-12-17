import { useState } from 'react';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';

import { AppIcon } from '@/components/icon/AppIcon';
import {
  Menu,
  MenuCheckItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSubMenu,
  MenuTrigger,
} from '@/components/ui/menu';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/utils';

import { locateBlock } from '../chrome/block-commands';
import {
  runBlockAction,
  runBlockVerb,
  type BlockMenuChoice,
  type BlockMenuSeparator,
} from '../chrome/block-menu-items';
import { imageMenuItems } from '../chrome/image-menu-items';
import type { BlockRegistry } from '../registry/build';
import type { EditorServices } from '../registry/types';
import { imageAlignOf } from './image-attrs';
import { captionRevealFor } from './image-caption-reveal';

/** Mounted through the NodeView portal bridge so the anchored menu can flip near the window edge. */

const PILL_BUTTON =
  'grid size-7 place-items-center rounded-md text-ink-3 transition-colors duration-[var(--duration-fast)] hover:bg-frame-hover hover:text-ink aria-expanded:bg-frame-hover aria-expanded:text-ink';

const ALIGN_BUTTONS = [
  { id: 'left', key: 'ImageAlignLeftTooltip', icon: 'align-left' },
  { id: 'center', key: 'ImageAlignCenterTooltip', icon: 'align-center' },
  { id: 'right', key: 'ImageAlignRightTooltip', icon: 'align-right' },
] as const;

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
  const [open, setOpen] = useState(false);

  const align = imageAlignOf(node);
  const sid = String(node.attrs.sid ?? '');
  const pos = getPos();

  // Built only while open since the size rows measure the column and that read would cost every picture.
  const location = open && pos !== undefined ? locateBlock(view.state, registry, pos, sid) : null;
  const entries =
    open && location
      ? imageMenuItems({
          view,
          registry,
          node: location.node,
          location,
          services,
          t,
          caption: captionRevealFor(view, sid),
        })
      : [];

  const target = location ? { pos: location.pos, sid } : null;

  const handleMenuOpenChange = (next: boolean) => {
    if (!next) {
      setOpen(false);
      return;
    }
    const resolved = pos !== undefined ? locateBlock(view.state, registry, pos, sid) : null;
    if (!resolved) return;
    setOpen(true);
  };

  const renderChoice = (entry: BlockMenuChoice | BlockMenuSeparator) => {
    if (entry.kind === 'separator') return <MenuSeparator key={entry.id} />;
    if (entry.kind === 'verb') {
      if (entry.checked !== undefined) {
        return (
          <MenuCheckItem
            key={entry.id}
            checked={entry.checked}
            icon={entry.icon}
            disabled={entry.disabled}
            onSelect={() => {
              if (target) runBlockVerb(view, registry, target, entry);
            }}
          >
            {entry.label}
          </MenuCheckItem>
        );
      }
      return (
        <MenuItem
          key={entry.id}
          icon={entry.icon}
          danger={entry.danger}
          disabled={entry.disabled}
          onSelect={() => {
            if (target) runBlockVerb(view, registry, target, entry);
          }}
        >
          {entry.label}
        </MenuItem>
      );
    }
    const run = () => {
      if (target) runBlockAction(view, registry, target, entry);
    };
    if (entry.checked === undefined) {
      return (
        <MenuItem key={entry.id} icon={entry.icon} danger={entry.danger} disabled={entry.disabled} onSelect={run}>
          {entry.label}
        </MenuItem>
      );
    }
    return (
      <MenuCheckItem key={entry.id} checked={entry.checked} icon={entry.icon} disabled={entry.disabled} onSelect={run}>
        {entry.label}
      </MenuCheckItem>
    );
  };

  return (
    <div
      contentEditable={false}
      suppressContentEditableWarning
      className={cn(
        'flex items-center gap-0.5 rounded-pop p-0.5',
        'bg-canvas/85 shadow-pop backdrop-blur-sm',
      )}
      // Keeps the caret where it was and stops ProseMirror reading the press as a click.
      onMouseDown={(event) => {
        event.preventDefault();
      }}
    >
      {ALIGN_BUTTONS.map((button) => (
        <button
          key={button.id}
          type="button"
          // Not a tab stop because the pointer already reaches these.
          tabIndex={-1}
          aria-label={t('NotesEditor', button.key)}
          title={t('NotesEditor', button.key)}
          aria-pressed={align === button.id}
          className={cn(PILL_BUTTON, align === button.id && 'bg-frame-hover text-ink')}
          onClick={() => {
            onAlign(button.id);
          }}
        >
          <AppIcon name={button.icon} size={14} />
        </button>
      ))}

      <span aria-hidden className="mx-0.5 h-4 w-px bg-line-soft" />

      <Menu open={open} onOpenChange={handleMenuOpenChange}>
        <MenuTrigger asChild>
          <button type="button" tabIndex={-1} aria-label={t('NotesEditor', 'ImageOptions')} className={PILL_BUTTON}>
            <AppIcon name="ellipsis" size={15} />
          </button>
        </MenuTrigger>
        {/* Not a tab stop so focus goes to the caption rather than back to the trigger. */}
        <MenuContent align="end" opensDialog>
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
              case 'verb':
              case 'action':
                return renderChoice(entry);
            }
            // A new entry kind with no case above fails here.
            const unhandled: never = entry;
            throw new Error(`[notes] no renderer for image menu entry ${JSON.stringify(unhandled)}`);
          })}
        </MenuContent>
      </Menu>
    </div>
  );
}
