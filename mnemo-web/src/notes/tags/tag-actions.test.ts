// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useSettingsStore } from '@/settings/store';

import { moveTagColour } from './tag-actions';
import { getTagColours, hueOfTag, pickedHue, setTagColour } from './tag-colours';

vi.mock('@/settings/api', () => ({
  fetchSettingValues: vi.fn(),
  putSettingValue: vi.fn(async () => undefined),
}));

beforeEach(() => useSettingsStore.setState({ values: {} }));

describe('moveTagColour', () => {
  it('carries a picked colour over to the new name', () => {
    setTagColour('math', 25);
    moveTagColour('math', 'maths', ['math'], []);
    expect(pickedHue('maths', getTagColours())).toBe(25);
    expect(pickedHue('math', getTagColours())).toBeUndefined();
  });

  it('keeps the colour a tag is drawn in when none was picked', () => {
    const drawn = hueOfTag('math', getTagColours());
    moveTagColour('math', 'algebra', ['math'], []);
    expect(hueOfTag('algebra', getTagColours())).toBe(drawn);
  });

  it('leaves the colour of a tag it merges into', () => {
    setTagColour('math', 25);
    setTagColour('algebra', 255);
    moveTagColour('math', 'algebra', ['math', 'algebra'], []);
    expect(pickedHue('algebra', getTagColours())).toBe(255);
    expect(pickedHue('math', getTagColours())).toBeUndefined();
  });

  it('leaves the old colour for a deck that keeps the old name, and the colour of a deck tag it merges into', () => {
    setTagColour('math', 25);
    moveTagColour('math', 'maths', ['math'], ['math']);
    expect(pickedHue('math', getTagColours())).toBe(25);
    expect(pickedHue('maths', getTagColours())).toBe(25);
    setTagColour('algebra', 255);
    moveTagColour('maths', 'algebra', ['maths'], ['algebra']);
    expect(pickedHue('algebra', getTagColours())).toBe(255);
  });

  it('keeps the colour on a change of case alone', () => {
    setTagColour('math', 25);
    moveTagColour('math', 'Math', ['math'], []);
    expect(pickedHue('math', getTagColours())).toBe(25);
  });
});
