import { afterEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '@/settings/store';
import { AUTO_BLOCK_THRESHOLD, windowingActive, windowingActiveFor, windowingSetting } from './mode';

function setSetting(value: string | undefined): void {
  const values = { ...useSettingsStore.getState().values };
  if (value === undefined) delete values['Notes.Windowing'];
  else values['Notes.Windowing'] = value;
  useSettingsStore.setState({ values });
}

afterEach(() => setSetting(undefined));

describe('windowing mode', () => {
  it('is auto when the setting is missing or unknown', () => {
    expect(windowingSetting()).toBe('auto');
    setSetting('maybe');
    expect(windowingSetting()).toBe('auto');
  });

  it('stays off for off', () => {
    setSetting('off');
    expect(windowingActive(100000)).toBe(false);
  });

  it('is always on for on', () => {
    setSetting('on');
    expect(windowingActive(1)).toBe(true);
  });

  it('turns auto on above the block threshold only', () => {
    expect(windowingActiveFor('auto', AUTO_BLOCK_THRESHOLD)).toBe(false);
    expect(windowingActiveFor('auto', AUTO_BLOCK_THRESHOLD + 1)).toBe(true);
  });
});
