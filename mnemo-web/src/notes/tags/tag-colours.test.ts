import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useSettingsStore } from '@/settings/store';

import { hueOfTag, parseTagColours, setTagColour, TAG_COLOURS_KEY } from './tag-colours';

vi.mock('@/settings/api', () => ({
  fetchSettingValues: vi.fn(),
  putSettingValue: vi.fn(async () => undefined),
}));
vi.mock('@/nav/api', () => ({ fetchNav: vi.fn(async () => []) }));

const stored = () => parseTagColours(String(useSettingsStore.getState().values[TAG_COLOURS_KEY] ?? ''));

beforeEach(() => useSettingsStore.setState({ values: {} }));

describe('parseTagColours', () => {
  it('reads a stored map and ignores anything else', () => {
    expect(parseTagColours('{"math":150,"bad":"x"}')).toEqual({ math: 150 });
    expect(parseTagColours('')).toEqual({});
    expect(parseTagColours('not json')).toEqual({});
    expect(parseTagColours('[1]')).toEqual({});
  });
});

describe('tag colours', () => {
  it('sets and clears a colour by lowercase name', () => {
    setTagColour('Math', 150);
    expect(stored()).toEqual({ math: 150 });
    setTagColour('math', null);
    expect(stored()).toEqual({});
  });

  it('treats names that exist on every object as ordinary tags', () => {
    expect(typeof hueOfTag('constructor', {})).toBe('number');
    setTagColour('constructor', 70);
    setTagColour('__proto__', 195);
    expect(stored().constructor).toBe(70);
    expect(hueOfTag('Constructor', stored())).toBe(70);
    expect(hueOfTag('__proto__', stored())).toBe(195);
  });

  it('falls back to a stable hue from the label', () => {
    expect(hueOfTag('math', {})).toBe(hueOfTag('math', {}));
    expect(hueOfTag('math', { math: 25 })).toBe(25);
  });
});
