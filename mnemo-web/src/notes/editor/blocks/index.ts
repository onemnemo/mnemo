// Order matters only where ProseMirror fills a content expression. Paragraph therefore comes first.

import type { AnyBlockModule } from '../registry/types';
import type { BlockDeps } from './shared';
import { headingBlock, paragraphBlock, quoteBlock } from './prose';
import { bulletItemBlock, checklistItemBlock, numberedItemBlock } from './lists';
import { codeBlock, sketchBlock } from './source';
import { dividerBlock, equationBlockModule, pageBlock } from './atoms';
import { imageBlock } from './image';
import { columnGroupBlock, twoColumnBlock } from './columns';
import { calloutBlock } from './callout';
import { databaseBlock } from './database';
import { tableBlock, tableCellBlock, tableRowBlock } from './table';

/** Nineteen modules for all twenty-two wire types. `heading` has four of them. */
export function createBlockModules(deps: BlockDeps): readonly AnyBlockModule[] {
  return [
    paragraphBlock(deps),
    headingBlock(deps),
    bulletItemBlock(deps),
    numberedItemBlock(deps),
    checklistItemBlock(deps),
    quoteBlock(deps),
    calloutBlock(deps),
    codeBlock(deps),
    dividerBlock(deps),
    twoColumnBlock(deps),
    columnGroupBlock(deps),
    // Follows the columns so the slash menu matches the desktop insert order.
    imageBlock(deps),
    // Follows the image. It sits in the media group rather than the prose group.
    tableBlock(deps),
    tableRowBlock(deps),
    tableCellBlock(deps),
    equationBlockModule(deps),
    pageBlock(deps),
    databaseBlock(deps),
    sketchBlock(deps),
  ];
}
