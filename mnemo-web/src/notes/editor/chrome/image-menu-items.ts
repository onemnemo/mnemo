// Each row re-reads the block at run time since a dialog is awaited and the note can change meanwhile.

import type { EditorState } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';

import { describeError } from '@/api/error-copy';
import { editImage } from '@/components/ui/image-editor/store';
import { isWholeCrop, type ImageCrop } from '@/components/ui/image-editor/geometry';
import { announceExport, exportSaveOptions, saveExport } from '@/api/export-file';
import type { TranslateFn } from '@/i18n/types';
import { toast } from '@/stores/toast';

import { cropsEqual, readCrop } from '../../model/image-crop';
import { sidsWithin } from '../../selection/block-selection';
import { getBlockSelection } from '../../selection/block-selection-plugin';
import { buildDeleteSelected } from '../../selection/delete-selected';
import { asOwnUndoStep } from '../history';
import {
  clampImageWidth,
  imageAlignOf,
  imagePathOf,
  imageWidthOf,
  IMAGE_SIZE_PRESETS,
  isPresetImageWidth,
  presetImageWidth,
} from '../blocks/image-attrs';
import { bakedImageFileName, bakeImage, copyBakedImage } from '../blocks/image-bake';
import { imageColumnWidthAt } from '../blocks/image-column';
import type { CaptionReveal } from '../blocks/image-caption-reveal';
import { lineText } from '../blocks/shared';
import type { BlockRegistry } from '../registry/build';
import type { EditorServices } from '../registry/types';
import { deleteBlock, locateBlock, type BlockLocation } from './block-commands';
import type { BlockMenuChoice, BlockMenuEntry } from './block-menu-items';

/** A picture raises no layer of its own so no request case is needed. */
export type ImageMenuEntry = Exclude<BlockMenuEntry, { kind: 'request' }>;

const ALIGNMENTS = [
  { id: 'left', key: 'ImageAlignLeftTooltip', icon: 'align-left' },
  { id: 'center', key: 'ImageAlignCenterTooltip', icon: 'align-center' },
  { id: 'right', key: 'ImageAlignRightTooltip', icon: 'align-right' },
] as const;

export interface ImageMenuOptions {
  readonly view: EditorView;
  readonly registry: BlockRegistry;
  readonly node: PMNode;
  readonly location: BlockLocation | null;
  readonly services: EditorServices;
  readonly t: TranslateFn;
  readonly caption: CaptionReveal | null;
}

/** ProseMirror shares attrs between nodes so the patch must not mutate them. */
function commitAttrs(view: EditorView, pos: number, patch: Record<string, unknown>): void {
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;
  view.dispatch(asOwnUndoStep(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...patch })));
}

function relocate(view: EditorView, registry: BlockRegistry, loc: BlockLocation): BlockLocation | null {
  return locateBlock(view.state, registry, loc.pos, String(loc.node.attrs.sid ?? ''));
}

function imageFrameWidth(view: EditorView, pos: number): number {
  const dom = view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) return 0;
  const frame = dom.querySelector('.notes-image-frame');
  if (!(frame instanceof HTMLElement)) return 0;
  return frame.getBoundingClientRect().width;
}

function storedCrop(crop: ImageCrop): ImageCrop | null {
  return isWholeCrop(crop) ? null : crop;
}

/** Without a stored width a crop would jump to the full column so the drawn width is kept. */
function commitCrop(
  view: EditorView,
  pos: number,
  crop: ImageCrop | null,
  extra: Record<string, unknown> = {},
): void {
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;
  const patch: Record<string, unknown> = { ...extra, crop };
  if (crop !== null && imageWidthOf(node) <= 0) {
    const drawn = imageFrameWidth(view, pos);
    if (drawn > 0) patch.width = clampImageWidth(drawn);
  }
  commitAttrs(view, pos, patch);
}

export function imageMenuItems({
  view,
  registry,
  node,
  location,
  services,
  t,
  caption,
}: ImageMenuOptions): readonly ImageMenuEntry[] {
  const ne = (key: string, params?: Record<string, string | number>) => t('NotesEditor', key, params);
  const common = (key: string) => t('Common', key);

  const path = imagePathOf(node);
  const align = imageAlignOf(node);
  const width = imageWidthOf(node);
  const columnWidth = location ? imageColumnWidthAt(view, location.pos) : 0;

  // Matches block-menu-items.ts so the whole selection is deleted.
  const selected = getBlockSelection(view.state).selected;
  const leaves = location ? sidsWithin(view.state.doc, registry, location.pos, location.node) : [];
  const inSelection = selected.size > 0 && leaves.some((sid) => selected.has(sid));

  const bytesOf = async (loc: BlockLocation): Promise<Blob> => {
    const url = services.assetUrl(imagePathOf(loc.node));
    if (url === null) throw new Error('Unresolvable image reference');
    return await bakeImage(url, readCrop(loc.node.attrs.crop));
  };

  const replace: BlockMenuChoice = {
    kind: 'action',
    id: 'image.replace',
    label: ne('ImageFlyoutReplace'),
    icon: 'image-plus',
    run: async (target, loc) => {
      const picked = await editImage({ title: ne('ImageFlyoutReplace'), confirm: ne('ImageEditorInsert') });
      if (!picked?.file) return;
      let assetId: string;
      try {
        assetId = await services.uploadAsset(picked.file);
      } catch {
        // Nothing was committed so the old picture stays.
        toast.warning(ne('ImageImportFailed'));
        return;
      }
      const current = relocate(target, registry, loc);
      if (!current) return;
      // Path and window in one transaction so no frame shows the new picture in the old window.
      commitCrop(target, current.pos, storedCrop(picked.crop), { path: assetId });
    },
  };

  const reframe: BlockMenuChoice = {
    kind: 'action',
    id: 'image.crop',
    label: ne('ImageCropReposition'),
    icon: 'crop',
    disabled: path.length === 0,
    run: async (target, loc) => {
      const source = imagePathOf(loc.node);
      if (source.length === 0) return;
      // The stored window is used so a second pass reframes the original.
      const url = services.assetUrl(source);
      if (url === null) {
        toast.warning(ne('ImageEditorLoadFailed'));
        return;
      }
      const picked = await editImage({
        src: url,
        crop: readCrop(loc.node.attrs.crop),
        title: ne('ImageCropReposition'),
        confirm: ne('ImageEditorApply'),
      });
      if (!picked) return;

      const extra: Record<string, unknown> = {};
      // The dialog accepts a dropped or pasted file. A reframe may therefore return a new picture.
      if (picked.file) {
        try {
          extra.path = await services.uploadAsset(picked.file);
        } catch {
          // Nothing was committed. The old window stays.
          toast.warning(ne('ImageImportFailed'));
          return;
        }
      }

      // Re-read after each await since the note can change while a dialog is open.
      const current = relocate(target, registry, loc);
      if (!current) return;
      const next = storedCrop(picked.crop);
      // Confirming without a change neither dirties the note nor adds an undo step.
      if (extra.path === undefined && cropsEqual(readCrop(current.node.attrs.crop), next)) return;
      commitCrop(target, current.pos, next, extra);
    },
  };

  const captionRow: BlockMenuChoice = {
    kind: 'action',
    id: 'image.caption',
    label: ne('ImageFlyoutCaption'),
    icon: 'captions',
    checked: caption?.visible() ?? false,
    disabled: caption === null,
    run: () => {
      caption?.toggle();
    },
  };

  const alignItems: BlockMenuChoice[] = ALIGNMENTS.map((option) => ({
    kind: 'action',
    id: `image.align.${option.id}`,
    label: ne(option.key),
    icon: option.icon,
    checked: align === option.id,
    run: (target, loc) => {
      if (imageAlignOf(loc.node) !== option.id) commitAttrs(target, loc.pos, { align: option.id });
    },
  }));

  const sizeItems: BlockMenuChoice[] = IMAGE_SIZE_PRESETS.map((preset) => ({
    kind: 'action',
    id: `image.size.${preset.id}`,
    label: ne('ImageSizeFormat', { 0: Math.round(preset.fraction * 100) }),
    checked: isPresetImageWidth(width, columnWidth, preset.fraction),
    run: (target, loc) => {
      // Measured again at the click. The pane may have been resized while the menu was open.
      const measured = imageColumnWidthAt(target, loc.pos);
      if (measured <= 0) return;
      commitAttrs(target, loc.pos, { width: presetImageWidth(measured, preset.fraction) });
    },
  }));

  const copy: BlockMenuChoice = {
    kind: 'action',
    id: 'image.copy',
    label: ne('ImageFlyoutCopyImage'),
    icon: 'copy',
    disabled: path.length === 0,
    run: async (_target, loc) => {
      try {
        await copyBakedImage(bytesOf(loc));
      } catch {
        // A failure needs a message or the user would not know the clipboard is empty.
        toast.warning(ne('ImageCopyFailed'));
      }
    },
  };

  const download: BlockMenuChoice = {
    kind: 'action',
    id: 'image.download',
    label: ne('ImageDownload'),
    icon: 'download',
    disabled: path.length === 0,
    run: async (_target, loc) => {
      try {
        const blob = await bytesOf(loc);
        const outcome = await saveExport(blob, {
          ...exportSaveOptions(common),
          fileName: bakedImageFileName(lineText(loc.node), ne('Image')),
        });
        announceExport(outcome, {
          title: common('ExportCompleteTitle'),
          downloaded: common('TransferExportFinished'),
        });
      } catch (error) {
        toast.warning(common('ExportFailedTitle'), {
          description: describeError(t, error),
        });
      }
    },
  };

  return [
    replace,
    reframe,
    captionRow,
    { kind: 'separator', id: 'image.sep.arrange' },
    { kind: 'submenu', id: 'image.align', label: ne('ImageAlign'), icon: 'align-center', items: alignItems },
    { kind: 'submenu', id: 'image.size', label: ne('ImageSize'), icon: 'notes/width', items: sizeItems },
    { kind: 'separator', id: 'image.sep.out' },
    copy,
    download,
    { kind: 'separator', id: 'image.sep.delete' },
    inSelection
      ? {
          kind: 'verb',
          id: 'delete',
          label: selected.size > 1 ? ne('DeleteBlocksFormat', { 0: selected.size }) : ne('ImageFlyoutDelete'),
          icon: 'common/trash',
          danger: true,
          // The selection announcer speaks the clear so this stays quiet.
          announce: null,
          build: (state: EditorState) => buildDeleteSelected(state, registry, selected),
        }
      : {
          kind: 'verb',
          id: 'delete',
          label: ne('ImageFlyoutDelete'),
          icon: 'common/trash',
          danger: true,
          // The document is never emptied so the last top-level block disables this row.
          disabled: (location?.parentPos ?? 0) < 0 && view.state.doc.childCount <= 1,
          announce: ne('BlockDeleted'),
          build: (state: EditorState, loc: BlockLocation) => deleteBlock(state, loc),
        },
  ];
}
