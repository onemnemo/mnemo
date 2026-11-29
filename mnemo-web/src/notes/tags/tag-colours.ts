import { getSettingValue, useSettingValue, useSettingsStore } from '@/settings/store';

export const TAG_COLOURS_KEY = 'Notes.TagColours';

export type TagColours = Readonly<Record<string, number>>;

export const TAG_SWATCHES = [
  { hue: 25, nameKey: 'TagColourRed' },
  { hue: 70, nameKey: 'TagColourAmber' },
  { hue: 150, nameKey: 'TagColourGreen' },
  { hue: 195, nameKey: 'TagColourTeal' },
  { hue: 255, nameKey: 'TagColourBlue' },
  { hue: 305, nameKey: 'TagColourPurple' },
  { hue: 350, nameKey: 'TagColourPink' },
] as const;

/** Stored as one JSON string setting so the colours are part of the profile. */
export function parseTagColours(raw: string): TagColours {
  try {
    const parsed: unknown = JSON.parse(raw || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, hue]) => typeof hue === 'number'));
  } catch {
    return {};
  }
}

export function useTagColours(): TagColours {
  const raw = useSettingValue(TAG_COLOURS_KEY, '');
  return parseTagColours(raw);
}

function write(colours: Map<string, number>) {
  void useSettingsStore.getState().setValue(TAG_COLOURS_KEY, JSON.stringify(Object.fromEntries(colours)));
}

function current(): Map<string, number> {
  return new Map(Object.entries(parseTagColours(getSettingValue(TAG_COLOURS_KEY, ''))));
}

/** Own keys only so a tag named constructor is an ordinary name. */
export function pickedHue(label: string, colours: TagColours): number | undefined {
  const key = label.toLowerCase();
  return Object.hasOwn(colours, key) ? colours[key] : undefined;
}

export function setTagColour(tag: string, hue: number | null) {
  const colours = current();
  if (hue === null) colours.delete(tag.toLowerCase());
  else colours.set(tag.toLowerCase(), hue);
  write(colours);
}

export function hueOfTag(label: string, colours: TagColours): number {
  const picked = pickedHue(label, colours);
  if (picked !== undefined) return picked;
  let hash = 0;
  for (let i = 0; i < label.length; i += 1) hash = (hash * 31 + label.charCodeAt(i)) % 360;
  return hash;
}
