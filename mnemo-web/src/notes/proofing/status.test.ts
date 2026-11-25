/**
 * Which languages a note is meant to be checked in, and which of them can be
 * used right now.
 *
 * The two answers are deliberately different. The effective set is what the
 * user chose and is what the "not checked at all" decision is read from, so a
 * dictionary still being read must not empty it. The ready set is what the
 * editor may actually send, and it grows as each dictionary finishes.
 */

import { describe, expect, it } from 'vitest';

import { proofingLanguage, proofingStatusOf } from './fixtures';
import { effectiveLanguages, isLoadingEffective, readyLanguageKey, readyLanguages } from './status';
import type { NoteProofing } from './types';

describe('the effective set', () => {
  it('is the global active set when the note says nothing', () => {
    expect(effectiveLanguages(proofingStatusOf(['en-US', 'es-ES']))).toEqual(['en-US', 'es-ES']);
  });

  it("is the note's own answer whenever it has one, empty included", () => {
    const note: NoteProofing = { mode: 'off', languages: [], effective: [] };
    expect(effectiveLanguages(proofingStatusOf(['en-US'], { note }))).toEqual([]);
  });

  it('is empty before the status arrives', () => {
    expect(effectiveLanguages(undefined)).toEqual([]);
  });
});

describe('the ready set', () => {
  it('keeps the chosen order rather than the catalogue order', () => {
    const status = proofingStatusOf(['es-ES', 'en-US'], {
      languages: [proofingLanguage('en-US', 'ready'), proofingLanguage('es-ES', 'ready')],
    });
    expect(readyLanguages(status)).toEqual(['es-ES', 'en-US']);
  });

  it('leaves out a dictionary that is still being read', () => {
    expect(readyLanguages(proofingStatusOf(['en-US', 'es-ES']))).toEqual(['en-US']);
  });

  it('leaves out a language the catalogue does not know at all', () => {
    expect(readyLanguages(proofingStatusOf(['en-US', 'fr-FR']))).toEqual(['en-US']);
  });

  it('leaves out a dictionary that could not be read, which no wait will bring back', () => {
    const status = proofingStatusOf(['en-US', 'es-ES'], {
      languages: [proofingLanguage('en-US', 'ready'), proofingLanguage('es-ES', 'broken')],
    });
    expect(readyLanguages(status)).toEqual(['en-US']);
  });
});

describe('polling', () => {
  it('runs while a language the note is checked in is loading', () => {
    expect(isLoadingEffective(proofingStatusOf(['en-US', 'es-ES']))).toBe(true);
  });

  it('stops when the only loading language is not one in use', () => {
    expect(isLoadingEffective(proofingStatusOf(['en-US']))).toBe(false);
  });

  it("follows the note's own set", () => {
    const note: NoteProofing = { mode: 'custom', languages: ['es-ES'], effective: ['es-ES'] };
    expect(isLoadingEffective(proofingStatusOf(['en-US'], { note }))).toBe(true);
  });

  it('does not run before the status arrives', () => {
    expect(isLoadingEffective(undefined)).toBe(false);
  });
});

describe('the ready key', () => {
  it('carries each ready language with its revision', () => {
    expect(readyLanguageKey(proofingStatusOf(['en-US', 'es-ES']))).toBe('en-US@1');
  });

  it('moves when a dictionary is replaced under the same id', () => {
    const replaced = proofingStatusOf(['en-US'], {
      languages: [{ ...proofingLanguage('en-US', 'ready'), revision: '2' }],
    });
    expect(readyLanguageKey(replaced)).toBe('en-US@2');
  });

  it('is empty before the status arrives', () => {
    expect(readyLanguageKey(undefined)).toBe('');
  });
});
