/**
 * The totals under a column. `calculate` is pure and returns a number, or null when there is nothing
 * to report (no values, no rows, a calculation the type does not offer). Percentages are 0 to 1.
 * Formatting is the caller's.
 */

import { read, type ReadableRow, specOf } from '../model/registry';
import type { Property } from '../model/schema';
import { isLiveOption } from '../table/option-list';
import { isEmptyFor } from './values';

function numbersOf(rows: readonly ReadableRow[], property: Property): number[] {
  const numbers: number[] = [];
  for (const row of rows) {
    const cell = read(row, property);
    if (cell?.kind === 'number') {
      numbers.push(cell.value);
    }
  }
  return numbers;
}

function median(sorted: readonly number[]): number {
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function calculateNumber(calcId: string, numbers: readonly number[]): number | null {
  if (numbers.length === 0) {
    return null;
  }
  let min = numbers[0];
  let max = numbers[0];
  let sum = 0;
  let magnitude = 0;
  for (const n of numbers) {
    sum += n;
    magnitude += Math.abs(n);
    min = n < min ? n : min;
    max = n > max ? n : max;
  }
  // A total no larger than what rounding alone can leave is 0, as for 0.1 + 0.2 - 0.3.
  if (Math.abs(sum) <= numbers.length * Number.EPSILON * magnitude) {
    sum = 0;
  }
  switch (calcId) {
    case 'sum':
      return sum;
    case 'average':
      return sum / numbers.length;
    case 'median':
      return median([...numbers].sort((a, b) => a - b));
    case 'min':
      return min;
    case 'max':
      return max;
    case 'range':
      return max - min;
    default:
      return null;
  }
}

function countValues(rows: readonly ReadableRow[], property: Property): number {
  let count = 0;
  for (const row of rows) {
    if (isEmptyFor(row, property)) {
      continue;
    }
    const cell = read(row, property);
    count += cell?.kind === 'multi' ? cell.optionIds.filter((id) => isLiveOption(property, id)).length : 1;
  }
  return count;
}

function countChecked(rows: readonly ReadableRow[], property: Property): number {
  let count = 0;
  for (const row of rows) {
    const cell = read(row, property);
    if (cell?.kind === 'check' && cell.value) {
      count += 1;
    }
  }
  return count;
}

/**
 * One calculation over the rows of a column. A multi cell adds one per option to `count_values`. A
 * created or edited column counts a row as empty only when it has no stamp.
 */
export function calculate(calcId: string, property: Property, rows: readonly ReadableRow[]): number | null {
  const spec = property.deleted === true ? null : specOf(property.type);
  if (!spec || !spec.calculations.includes(calcId)) {
    return null;
  }
  const total = rows.length;
  switch (calcId) {
    case 'count_all':
      return total;
    case 'count_values':
      return countValues(rows, property);
    case 'count_empty':
      return rows.filter((row) => isEmptyFor(row, property)).length;
    case 'count_not_empty':
      return rows.filter((row) => !isEmptyFor(row, property)).length;
    case 'percent_empty':
      return total === 0 ? null : rows.filter((row) => isEmptyFor(row, property)).length / total;
    case 'percent_not_empty':
      return total === 0 ? null : rows.filter((row) => !isEmptyFor(row, property)).length / total;
    case 'checked':
      return countChecked(rows, property);
    case 'unchecked':
      return total - countChecked(rows, property);
    case 'percent_checked':
      return total === 0 ? null : countChecked(rows, property) / total;
    default:
      return calculateNumber(calcId, numbersOf(rows, property));
  }
}
