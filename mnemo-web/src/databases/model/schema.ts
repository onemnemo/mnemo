/**
 * The columns and views of a database, read from `DatabaseDto.properties` and `.views`. Pure: no
 * React, no HTTP client. Each element decodes on its own by the rules of `DatabaseSchemaCodec.cs`,
 * and both read `fixtures/schema-vectors.json`. An element that breaks a rule stays `raw`, the JSON
 * it was found as, in its place, and is shown read only. Decoding only reads: the web never writes
 * these arrays back, so unknown keys are not kept.
 */

/** A decoded element, or the JSON of one that broke a rule. */
export type SchemaElement<T> =
  | { readonly kind: 'item'; readonly item: T }
  | { readonly kind: 'raw'; readonly json: unknown };

export interface SelectOption {
  readonly id: string;
  readonly name?: string;
  readonly color?: string;
  readonly deleted?: boolean;
  /** For a status option: `todo`, `doing` or `done`. */
  readonly group?: string;
}

export interface PropertyConfig {
  readonly format?: string;
  readonly decimals?: number;
  /** An ISO 4217 code, shown while the format is currency. */
  readonly currency?: string;
  /** Shown after the number while the format is unit. */
  readonly unit?: string;
  readonly hour12?: boolean;
  readonly default?: string;
  readonly options?: readonly SchemaElement<SelectOption>[];
}

export interface Property {
  readonly id: string;
  readonly name?: string;
  /** One line about what the property is for. */
  readonly description?: string;
  /** May name a type a newer build added. */
  readonly type?: string;
  readonly config?: PropertyConfig;
  readonly deleted?: boolean;
}

export interface ViewFilter {
  readonly id: string;
  readonly propertyId?: string;
  readonly condition?: string;
  /** Any JSON value. Absent when the key is absent; a stored `null` is kept as `null`. */
  readonly value?: unknown;
}

export interface ViewSort {
  readonly id: string;
  readonly propertyId?: string;
  readonly direction?: string;
}

export interface ViewGroup {
  readonly propertyId: string;
  readonly hideEmpty?: boolean;
  /** Board columns not shown, by group key. */
  readonly hidden?: readonly string[];
}

export interface View {
  readonly id: string;
  readonly name?: string;
  /** `table`, `board` or `list`; a layout a newer build added is kept. */
  readonly layout?: string;
  /** The tab position, a sort key. */
  readonly order?: string;
  readonly filters?: readonly SchemaElement<ViewFilter>[];
  readonly sorts?: readonly SchemaElement<ViewSort>[];
  readonly group?: ViewGroup;
  /** Property ids in display order. */
  readonly visible?: readonly string[];
  readonly widths?: Readonly<Record<string, number>>;
  /** Property id to the id of the footer calculation under that column. */
  readonly calcs?: Readonly<Record<string, string>>;
  /** Whether a row shows its page icon next to the title. */
  readonly showIcon?: boolean;
  readonly openIn?: string;
  readonly ownerBlockId?: string;
}

export interface DatabaseSchema {
  readonly properties: readonly SchemaElement<Property>[];
  readonly views: readonly SchemaElement<View>[];
}

type JsonObject = Readonly<Record<string, unknown>>;

const BAD = Symbol('bad');
type Bad = typeof BAD;

function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isBool(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

/** The host reads a number as an int only when it is a whole number inside 32 bits. */
function isInt32(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function isStringList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every(isString);
}

function isOwner(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

/** The value of a key when it is absent (undefined) or passes the check; `BAD` when it fails. */
function field<T>(source: JsonObject, key: string, check: (value: unknown) => value is T): T | undefined | Bad {
  if (!Object.hasOwn(source, key)) {
    return undefined;
  }
  const value = source[key];
  return check(value) ? value : BAD;
}

function item<T>(value: T): SchemaElement<T> {
  return { kind: 'item', item: value };
}

function decodeElements<T>(
  list: readonly unknown[],
  decode: (json: unknown) => T | null,
): readonly SchemaElement<T>[] {
  return list.map((json) => {
    const decoded = decode(json);
    return decoded === null ? { kind: 'raw', json } : item(decoded);
  });
}

function decodeOption(json: unknown): SelectOption | null {
  if (!isRecord(json)) {
    return null;
  }
  const id = field(json, 'id', isId);
  const name = field(json, 'name', isString);
  const color = field(json, 'color', isString);
  const group = field(json, 'group', isString);
  const deleted = field(json, 'deleted', isBool);
  if (id === undefined || id === BAD || name === BAD || color === BAD || group === BAD || deleted === BAD) {
    return null;
  }
  return { id, name, color, group, deleted };
}

function decodeConfig(json: unknown): PropertyConfig | null {
  if (!isRecord(json)) {
    return null;
  }
  const format = field(json, 'format', isString);
  const defaultOption = field(json, 'default', isString);
  const decimals = field(json, 'decimals', isInt32);
  const currency = field(json, 'currency', isString);
  const unit = field(json, 'unit', isString);
  const hour12 = field(json, 'hour12', isBool);
  const options = field(json, 'options', isArray);
  if (format === BAD || defaultOption === BAD || decimals === BAD || currency === BAD || unit === BAD || hour12 === BAD || options === BAD) {
    return null;
  }
  return {
    format,
    default: defaultOption,
    decimals,
    currency,
    unit,
    hour12,
    options: options === undefined ? undefined : decodeElements(options, decodeOption),
  };
}

function decodeProperty(json: unknown): Property | null {
  if (!isRecord(json)) {
    return null;
  }
  const id = field(json, 'id', isId);
  const name = field(json, 'name', isString);
  const description = field(json, 'description', isString);
  const type = field(json, 'type', isString);
  const deleted = field(json, 'deleted', isBool);
  const config = Object.hasOwn(json, 'config') ? decodeConfig(json.config) : undefined;
  if (id === undefined || id === BAD || name === BAD || description === BAD || type === BAD || deleted === BAD || config === null) {
    return null;
  }
  return { id, name, description, type, config, deleted };
}

function decodeFilter(json: unknown): ViewFilter | null {
  if (!isRecord(json)) {
    return null;
  }
  const id = field(json, 'id', isId);
  const propertyId = field(json, 'propertyId', isString);
  const condition = field(json, 'condition', isString);
  if (id === undefined || id === BAD || propertyId === BAD || condition === BAD) {
    return null;
  }
  return { id, propertyId, condition, ...(Object.hasOwn(json, 'value') ? { value: json.value } : {}) };
}

function decodeSort(json: unknown): ViewSort | null {
  if (!isRecord(json)) {
    return null;
  }
  const id = field(json, 'id', isId);
  const propertyId = field(json, 'propertyId', isString);
  const direction = field(json, 'direction', isString);
  if (id === undefined || id === BAD || propertyId === BAD || direction === BAD) {
    return null;
  }
  return { id, propertyId, direction };
}

/** `undefined` for a group of null or none, `null` for one that breaks a rule. */
function decodeGroup(json: unknown): ViewGroup | undefined | null {
  if (json === null) {
    return undefined;
  }
  if (!isRecord(json)) {
    return null;
  }
  const propertyId = field(json, 'propertyId', isString);
  const hideEmpty = field(json, 'hideEmpty', isBool);
  const hidden = field(json, 'hidden', isStringList);
  if (propertyId === undefined || propertyId === BAD || hideEmpty === BAD || hidden === BAD) {
    return null;
  }
  return { propertyId, hideEmpty, ...(hidden === undefined ? {} : { hidden }) };
}

function isWidths(value: unknown): value is Readonly<Record<string, number>> {
  return isRecord(value) && Object.values(value).every(isFiniteNumber);
}

function isCalcs(value: unknown): value is Readonly<Record<string, string>> {
  return isRecord(value) && Object.values(value).every(isString);
}

function decodeView(json: unknown): View | null {
  if (!isRecord(json)) {
    return null;
  }
  const id = field(json, 'id', isId);
  const name = field(json, 'name', isString);
  const layout = field(json, 'layout', isString);
  const order = field(json, 'order', isString);
  const openIn = field(json, 'openIn', isString);
  const owner = field(json, 'ownerBlockId', isOwner);
  const filters = field(json, 'filters', isArray);
  const sorts = field(json, 'sorts', isArray);
  const visible = field(json, 'visible', isStringList);
  const widths = field(json, 'widths', isWidths);
  const calcs = field(json, 'calcs', isCalcs);
  const showIcon = field(json, 'showIcon', isBool);
  const group = Object.hasOwn(json, 'group') ? decodeGroup(json.group) : undefined;
  if (
    id === undefined ||
    id === BAD ||
    name === BAD ||
    layout === BAD ||
    order === BAD ||
    openIn === BAD ||
    owner === BAD ||
    filters === BAD ||
    sorts === BAD ||
    visible === BAD ||
    widths === BAD ||
    calcs === BAD ||
    showIcon === BAD ||
    group === null
  ) {
    return null;
  }
  return {
    id,
    name,
    layout,
    order,
    filters: filters === undefined ? undefined : decodeElements(filters, decodeFilter),
    sorts: sorts === undefined ? undefined : decodeElements(sorts, decodeSort),
    group,
    visible,
    widths,
    calcs,
    showIcon,
    openIn,
    ownerBlockId: owner ?? undefined,
  };
}

/** One stored property: decoded, or kept as the JSON it was found as. */
export function decodePropertyElement(json: unknown): SchemaElement<Property> {
  const decoded = decodeProperty(json);
  return decoded === null ? { kind: 'raw', json } : item(decoded);
}

/** One stored view: decoded, or kept as the JSON it was found as. */
export function decodeViewElement(json: unknown): SchemaElement<View> {
  const decoded = decodeView(json);
  return decoded === null ? { kind: 'raw', json } : item(decoded);
}

/** Reads the `properties` and `views` of a database record. Anything that is not an array is empty. */
export function decodeSchema(dto: { readonly properties: unknown; readonly views: unknown }): DatabaseSchema {
  return {
    properties: isArray(dto.properties) ? dto.properties.map(decodePropertyElement) : [],
    views: isArray(dto.views) ? dto.views.map(decodeViewElement) : [],
  };
}

function itemsOf<T>(elements: readonly SchemaElement<T>[]): T[] {
  const items: T[] = [];
  for (const element of elements) {
    if (element.kind === 'item') {
      items.push(element.item);
    }
  }
  return items;
}

/** The property with this id, deleted or not. A raw property is not found. */
export function propertyById(schema: DatabaseSchema, id: string): Property | undefined {
  return itemsOf(schema.properties).find((property) => property.id === id);
}

/** The properties that are not deleted, in schema order. A raw property is left out. */
export function liveProperties(schema: DatabaseSchema): Property[] {
  return itemsOf(schema.properties).filter((property) => property.deleted !== true);
}

/** The view with this id. A raw view is not found. */
export function viewById(schema: DatabaseSchema, id: string): View | undefined {
  return itemsOf(schema.views).find((view) => view.id === id);
}

/**
 * The properties a view shows, in order. With a `visible` list: those ids, skipping unknown, deleted
 * and repeated ones. Without one: every live property in schema order, the title first.
 */
export function visiblePropertiesOf(view: View, schema: DatabaseSchema): Property[] {
  const live = liveProperties(schema);
  if (view.visible === undefined) {
    return [...live.filter((property) => property.id === 'title'), ...live.filter((property) => property.id !== 'title')];
  }
  const byId = new Map(live.map((property) => [property.id, property]));
  const shown: Property[] = [];
  for (const id of new Set(view.visible)) {
    const property = byId.get(id);
    if (property) {
      shown.push(property);
    }
  }
  return shown;
}

/**
 * The readable views in tab order: by `order` compared by code unit (a view with none sorts first),
 * ties by position in the stored array. Of two views with one id, the first stored is kept.
 */
export function orderedViews(schema: DatabaseSchema): View[] {
  const seen = new Set<string>();
  const unique: { view: View; position: number }[] = [];
  for (const view of itemsOf(schema.views)) {
    if (!seen.has(view.id)) {
      seen.add(view.id);
      unique.push({ view, position: unique.length });
    }
  }
  const keyOf = (view: View) => view.order ?? '';
  unique.sort((a, b) => {
    const x = keyOf(a.view);
    const y = keyOf(b.view);
    return x < y ? -1 : x > y ? 1 : a.position - b.position;
  });
  return unique.map((entry) => entry.view);
}
