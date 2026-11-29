// Width and align are part of the autosave change signal since a drag resize writes them.

import type { AiSegment, AnyBlockModule } from '../registry/types';
import type { Block, BlockType, InlineSpan } from '../../model/types';
import type { ImageCrop } from '@/components/ui/image-editor/geometry';
import { cropAttributeOf, readCrop, readCropAttribute } from '../../model/image-crop';
import { plainSpan } from '../../model/spans';
import { defineBlock, lineText, type BlockDeps } from './shared';

function escapeImageAlt(alt: string): string {
  return alt.replaceAll('\\', '\\\\').replaceAll(']', '\\]').replace(/\r\n|\r|\n/g, ' ');
}
import { imageView } from './image-view';
import { insertAtomicBlock } from './slash-insert';

/** Reading alt back would flatten a caption's formatting on the second save. Alt is therefore used only when the line is empty. */
function captionSpans(alt: string, spans: readonly InlineSpan[]): readonly InlineSpan[] {
  const hasContent = spans.some((s) => s.kind !== 'text' || s.text.length > 0);
  if (hasContent) return spans;
  return alt.length > 0 ? [plainSpan(alt)] : spans;
}

export function imageBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock<{
    path: string;
    alt: string;
    width: number;
    align: string;
    crop: ImageCrop | null;
  }>(
    {
      nodeName: 'image',
      wireTypes: ['Image'],
      attrs: {
        path: { default: '' },
        alt: { default: '' },
        width: { default: 0 },
        align: { default: 'left' },
        // Must be declared since fromJSON silently drops an undeclared attr.
        crop: { default: null },
      },
      nodeOptions: {
        parseDOM: [
          // Own output first or a pasted copy would degrade to its caption text.
          {
            tag: 'figure[data-image]',
            getAttrs: (n) => {
              const el = n as HTMLElement;
              return {
                path: el.getAttribute('data-image') ?? '',
                // Derived from the caption on save. It is not restated here.
                alt: '',
                width: Number(el.getAttribute('data-width')) || 0,
                align: el.getAttribute('data-align') ?? 'left',
                crop: readCropAttribute(el.getAttribute('data-crop')),
              };
            },
          },
          {
            tag: 'img[src]',
            getAttrs: (n) => {
              const el = n as HTMLElement;
              return {
                path: el.getAttribute('src') ?? '',
                alt: el.getAttribute('alt') ?? '',
                width: Number(el.getAttribute('width')) || 0,
                align: el.getAttribute('data-align') ?? 'left',
                crop: null,
              };
            },
          },
        ],
        // The path is a stored reference not a URL so a raw src would fail to load.
        toDOM: (node) => {
          const crop = cropAttributeOf(readCrop(node.attrs.crop));
          return [
            'figure',
            {
              'data-image': String(node.attrs.path),
              'data-align': String(node.attrs.align),
              ...(Number(node.attrs.width) > 0 ? { 'data-width': String(node.attrs.width) } : {}),
              ...(crop.length > 0 ? { 'data-crop': crop } : {}),
            },
            0,
          ];
        },
      },
      attrsFrom: (block) => ({
        path: block.payload.kind === 'image' ? block.payload.path : '',
        alt: block.payload.kind === 'image' ? block.payload.alt : '',
        width: block.payload.kind === 'image' ? block.payload.width : 0,
        align: block.payload.kind === 'image' ? block.payload.align : 'left',
        crop: block.payload.kind === 'image' ? block.payload.crop : null,
      }),
      spansFor: (block: Block) =>
        captionSpans(block.payload.kind === 'image' ? block.payload.alt : '', block.spans),
      wireFrom: (node) => ({
        type: 'Image' as BlockType,
        payload: {
          kind: 'image' as const,
          path: String(node.attrs.path ?? ''),
          // Written from the line. The two copies then cannot drift apart.
          alt: lineText(node),
          width: Number(node.attrs.width) || 0,
          align: String(node.attrs.align ?? 'left'),
          // Revalidated since a document restored from JSON can hold any value in an attr.
          crop: readCrop(node.attrs.crop),
        },
      }),
      // A caption break folds to a space since the reference is one line.
      toMarkdown: (node) =>
        `![${escapeImageAlt(lineText(node))}](${String(node.attrs.path ?? '')})\n`,
      segmentsFor: (_node, text): readonly AiSegment[] =>
        text.length > 0 ? [{ kind: 'imageAlt', text, offset: 0 }] : [],
      estimate: (node, ctx) => {
        const width = Math.min(Number(node.attrs.width) || ctx.availableWidth, ctx.availableWidth);
        const crop = readCrop(node.attrs.crop);
        // Without a crop a common ratio is assumed until the image decodes.
        return Math.round(crop === null ? width * 0.66 : width / crop.aspect) + 32;
      },
      realizedView: imageView,
      slash: [
        {
          label: 'Image',
          description: 'ImageDescription',
          icon: 'common/image',
          // Inserted empty so the slash menu never blocks on a file dialog.
          group: 'insert',
          insert: insertAtomicBlock('image'),
        },
      ],
    },
    deps,
  );
}
