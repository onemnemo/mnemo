/**
 * Date values of a database cell: a day or a wall-clock minute, optionally a range, optionally
 * pinned to an IANA zone. Pure: no React, no HTTP client. The C# codec follows the same rules and
 * both read `fixtures/value-vectors.json`.
 *
 * `start` and `end` stay as written (`YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`). An instant is only worked
 * out to compare two values, and it is a number of milliseconds, clamped to the years 0001 to 9999.
 */

export interface DateValue {
  readonly start: string;
  readonly end?: string;
  readonly tz?: string;
  /** Keys this build does not know, written back unchanged. */
  readonly extra?: Readonly<Record<string, unknown>>;
}

const KNOWN_KEYS = new Set(['start', 'end', 'tz']);

/** 0001-01-01T00:00:00.000Z */
export const MIN_INSTANT = -62135596800000;
/** 9999-12-31T23:59:59.999Z */
export const MAX_INSTANT = 253402300799999;

const DAY_MS = 86_400_000;
const WALL_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;

interface Wall {
  readonly ms: number;
  readonly hasTime: boolean;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** The wall time as milliseconds as if it were UTC. Date.UTC would read years 0 to 99 as 19xx. */
function wallMs(year: number, month: number, day: number, hour: number, minute: number, second = 0): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);
  return date.getTime();
}

/** Splits a day or a wall time. Null for anything else: seconds, an offset, year 0000, a day that does not exist. */
function parseWall(text: string): Wall | null {
  const match = WALL_PATTERN.exec(text);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hasTime = match[4] !== undefined;
  const hour = hasTime ? Number(match[4]) : 0;
  const minute = hasTime ? Number(match[5]) : 0;
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month) || hour > 23 || minute > 59) {
    return null;
  }
  return { ms: wallMs(year, month, day, hour, minute), hasTime };
}

/** True when the value follows every rule of a date value. */
export function isValidDateValue(value: DateValue): boolean {
  const start = parseWall(value.start);
  if (!start) {
    return false;
  }
  if (value.end !== undefined) {
    if (value.end.length !== value.start.length || !parseWall(value.end) || value.end < value.start) {
      return false;
    }
  }
  return value.tz === undefined || (value.tz.length > 0 && start.hasTime);
}

/**
 * Reads the `v` of a date cell. Null when it breaks a rule: not an object, a missing or mistyped key,
 * a malformed or impossible date, mixed forms, an end before the start, or a zone on a whole day.
 */
export function parseDateValue(json: unknown): DateValue | null {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return null;
  }
  const record: Record<string, unknown> = { ...json };
  const { start, end, tz } = record;
  if (typeof start !== 'string') {
    return null;
  }
  if (end !== undefined && typeof end !== 'string') {
    return null;
  }
  if (tz !== undefined && typeof tz !== 'string') {
    return null;
  }
  const extraEntries = Object.entries(record).filter(([key]) => !KNOWN_KEYS.has(key));
  const value: DateValue = {
    start,
    ...(end !== undefined ? { end } : {}),
    ...(tz !== undefined ? { tz } : {}),
    ...(extraEntries.length > 0 ? { extra: Object.fromEntries(extraEntries) } : {}),
  };
  return isValidDateValue(value) ? value : null;
}

/** The JSON of a date value, keys in the order the server writes them. */
export function encodeDateValue(value: DateValue): Record<string, unknown> {
  return {
    start: value.start,
    ...(value.end !== undefined ? { end: value.end } : {}),
    ...(value.tz !== undefined ? { tz: value.tz } : {}),
    ...value.extra,
  };
}

// ---- Zones -----------------------------------------------------------------------------------

const formatters = new Map<string, Intl.DateTimeFormat | null>();

function formatterFor(zone: string): Intl.DateTimeFormat | null {
  let formatter = formatters.get(zone);
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
      });
    } catch {
      formatter = null;
    }
    formatters.set(zone, formatter);
  }
  return formatter;
}

/**
 * The zone's offset from UTC at an instant, in milliseconds. The probe stays two days inside the
 * range because a zone behind UTC reports a local year before 0001 at the first instant, and the
 * formatter cannot write that year.
 */
function offsetAt(formatter: Intl.DateTimeFormat, instant: number): number {
  const at = Math.floor(Math.min(Math.max(instant, MIN_INSTANT + 2 * DAY_MS), MAX_INSTANT) / 1000) * 1000;
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(new Date(at))) {
    if (part.type !== 'literal') {
      parts[part.type] = Number(part.value);
    }
  }
  return wallMs(parts.year, parts.month, parts.day, parts.hour, parts.minute, parts.second) - at;
}

/**
 * The instant a wall time is in a zone. A time inside a daylight saving gap moves forward by the gap
 * and an ambiguous one takes the earlier instant.
 */
function resolveInZone(wall: number, formatter: Intl.DateTimeFormat): number {
  const before = offsetAt(formatter, wall - DAY_MS);
  const after = offsetAt(formatter, wall + DAY_MS);
  if (before === after) {
    return wall - before;
  }
  const first = wall - before;
  const second = wall - after;
  const firstHolds = offsetAt(formatter, first) === before;
  const secondHolds = offsetAt(formatter, second) === after;
  if (firstHolds && secondHolds) {
    return Math.min(first, second);
  }
  if (secondHolds) {
    return second;
  }
  return first;
}

function instantOfText(text: string, tz: string | undefined, viewerZone: string): number {
  const wall = parseWall(text);
  if (!wall) {
    throw new Error('Not a date value.');
  }
  const own = wall.hasTime && tz !== undefined ? formatterFor(tz) : null;
  const formatter = own ?? formatterFor(viewerZone) ?? formatterFor('UTC');
  const instant = formatter ? resolveInZone(wall.ms, formatter) : wall.ms;
  return Math.min(Math.max(instant, MIN_INSTANT), MAX_INSTANT);
}

/**
 * The instant a value starts at, in milliseconds since the epoch. A whole day starts at midnight in
 * the viewer's zone; a wall time is that time in the value's own zone, or in the viewer's zone when
 * the value has none or this engine does not know it. Clamped to years 0001 to 9999.
 */
export function instantOf(value: DateValue, viewerZone: string): number {
  return instantOfText(value.start, value.tz, viewerZone);
}

/** The instant a value ends at, or null when it has no end. Resolved like the start. */
export function endInstantOf(value: DateValue, viewerZone: string): number | null {
  return value.end === undefined ? null : instantOfText(value.end, value.tz, viewerZone);
}

function hasTime(value: DateValue): boolean {
  return value.start.length > 10;
}

/**
 * Orders two values: by start instant, then a whole day before a wall time at the same instant, then
 * by end instant with no end first. Returns a negative number, zero or a positive number.
 */
export function compareDateValues(a: DateValue, b: DateValue, viewerZone: string): number {
  const byStart = instantOf(a, viewerZone) - instantOf(b, viewerZone);
  if (byStart !== 0) {
    return byStart;
  }
  const byForm = Number(hasTime(a)) - Number(hasTime(b));
  if (byForm !== 0) {
    return byForm;
  }
  const endA = endInstantOf(a, viewerZone);
  const endB = endInstantOf(b, viewerZone);
  if (endA === null || endB === null) {
    return Number(endA !== null) - Number(endB !== null);
  }
  return endA - endB;
}

/** An instant as `YYYY-MM-DDTHH:mm:ss.fffZ`, the form the shared vectors use. */
export function formatInstant(instant: number): string {
  return new Date(instant).toISOString();
}
