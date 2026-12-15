/**
 * Plain cell text for CSV, Markdown and copy as Markdown. It ignores locale and property format.
 * The host's `CellText` writes the same text. Both test against the `text` cases in `value-vectors.json`.
 */

import { formatNumber } from './cell';
import { read, readInstant, type ReadableRow } from './registry';
import type { Property } from './schema';

function optionName(property: Property, id: string): string {
  for (const element of property.config?.options ?? []) {
    if (element.kind === 'item' && element.item.id === id && element.item.deleted !== true) return element.item.name ?? '';
  }
  return '';
}

function instantText(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}

export function textForm(row: ReadableRow, property: Property): string {
  const type = property.type;
  if (type === 'title') return row.title;
  if (type === 'created' || type === 'edited') {
    const instant = readInstant(row, type);
    return instant === null ? '' : instantText(instant);
  }
  const cell = read(row, property);
  if (cell === null) return type === 'check' ? 'false' : '';
  switch (cell.kind) {
    case 'text':
      return cell.value;
    case 'number':
      return formatNumber(cell.value);
    case 'option':
      return optionName(property, cell.optionId);
    case 'multi':
      return cell.optionIds
        .map((id) => optionName(property, id))
        .filter((name) => name !== '')
        .join(', ');
    case 'date':
      return cell.value.end === undefined ? cell.value.start : `${cell.value.start}/${cell.value.end}`;
    case 'check':
      return cell.value ? 'true' : 'false';
    default:
      return '';
  }
}
