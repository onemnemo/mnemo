// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '@/settings/store';
import { heightCacheEnabled, heightProfile } from './profile';

afterEach(() => {
  useSettingsStore.setState({ values: {} });
  delete (window as { __MNEMO_ENGINE__?: string }).__MNEMO_ENGINE__;
});

describe('height profile', () => {
  it('keeps rows from the two layouts apart', () => {
    expect(heightProfile(true)).not.toBe(heightProfile(false));
  });

  it('keeps rows from the two engines apart', () => {
    (window as { __MNEMO_ENGINE__?: string }).__MNEMO_ENGINE__ = 'chromium';
    const chromium = heightProfile(true);
    (window as { __MNEMO_ENGINE__?: string }).__MNEMO_ENGINE__ = 'webkit';
    expect(heightProfile(true)).not.toBe(chromium);
  });
});

describe('heightCacheEnabled', () => {
  it('follows the developer setting on Chromium only without windowing', () => {
    useSettingsStore.setState({ values: { 'Notes.HeightCache': true } });
    (window as { __MNEMO_ENGINE__?: string }).__MNEMO_ENGINE__ = 'chromium';
    expect(heightCacheEnabled()).toBe(true);
    (window as { __MNEMO_ENGINE__?: string }).__MNEMO_ENGINE__ = 'webkit';
    expect(heightCacheEnabled()).toBe(false);
  });

  it('is on for a windowed note on every engine', () => {
    (window as { __MNEMO_ENGINE__?: string }).__MNEMO_ENGINE__ = 'webkit';
    expect(heightCacheEnabled(true)).toBe(true);
  });
});
