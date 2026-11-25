/**
 * How a language reads in the app's UI language.
 *
 * The names come from the runtime, so the rule that decides whether a region is
 * worth showing runs on what the reader sees: two entries that share a name in
 * one UI language need not share one in the next.
 */

import { describe, expect, it } from 'vitest';

import { createLanguageNamer, labelOf } from './language-names';
import type { ProofingLanguage } from './types';

function language(over: Partial<ProofingLanguage> = {}): ProofingLanguage {
  return {
    id: 'en-US',
    name: 'English',
    region: 'United States',
    state: 'ready',
    source: 'bundled',
    removable: false,
    revision: '1',
    ...over,
  };
}

const ENGLISH = language();
const BRITISH = language({ id: 'en-GB', region: 'United Kingdom' });
const SPANISH = language({ id: 'es-ES', name: 'Spanish', region: 'Spain' });

describe('naming a language', () => {
  it('reads the name and the region in the UI language', () => {
    const nb = createLanguageNamer('nb');
    expect(nb.name(ENGLISH)).toBe('Engelsk');
    expect(nb.region(ENGLISH)).toBe('USA');
  });

  it('capitalises names the runtime writes in lower case', () => {
    expect(createLanguageNamer('es').name(SPANISH)).toBe('Español');
  });

  it('reads English names for an English UI', () => {
    const en = createLanguageNamer('en');
    expect(en.name(SPANISH)).toBe('Spanish');
    expect(en.region(SPANISH)).toBe('Spain');
  });

  it('falls back to the host names when the runtime has none', () => {
    const odd = language({ id: 'zz-QQ', name: 'Zed', region: 'Quux' });
    const en = createLanguageNamer('en');
    expect(en.name(odd)).toBe('Zed');
    expect(en.region(odd)).toBe('Quux');
  });

  it('falls back when the locale is not one the runtime knows', () => {
    const broken = createLanguageNamer('not a locale');
    expect(broken.name(ENGLISH)).toBe('English');
    expect(broken.region(ENGLISH)).toBe('United States');
  });

  it('names a language that has no region', () => {
    const bare = language({ id: 'eo', name: 'Esperanto', region: '' });
    expect(createLanguageNamer('en').region(bare)).toBe('');
  });
});

describe('labelling a language among its peers', () => {
  const en = createLanguageNamer('en');
  const nb = createLanguageNamer('nb');

  it('leaves the region off a name nothing else shares', () => {
    expect(labelOf(ENGLISH, [ENGLISH, SPANISH], en)).toBe('English');
    expect(labelOf(SPANISH, [ENGLISH, SPANISH], nb)).toBe('Spansk');
  });

  it('adds the region when two entries share a name', () => {
    const pool = [ENGLISH, BRITISH, SPANISH];
    expect(labelOf(ENGLISH, pool, en)).toBe('English (United States)');
    expect(labelOf(BRITISH, pool, nb)).toBe('Engelsk (Storbritannia)');
    expect(labelOf(SPANISH, pool, en)).toBe('Spanish');
  });

  it('does not add an empty region to a shared name', () => {
    const bare = language({ id: 'eo', name: 'Esperanto', region: '' });
    const twin = language({ id: 'eo-XX', name: 'Esperanto', region: '' });
    expect(labelOf(bare, [bare, twin], en)).toBe('Esperanto');
  });
});
