/**
 * The right-click menu translates through `t('NotesEditor', key)`, and nothing
 * connects the key to whether it exists. This pins every proofing key the menu
 * and the note surface ask for against the real bundle.
 */

import { describe, expect, it } from 'vitest';

import { mergedEnglishBundle, readRepoText, resolves } from '@/i18n/test-bundle';

const MENU = readRepoText('mnemo-web', 'src', 'notes', 'editor', 'chrome', 'EditorContextMenu.tsx');
const SURFACE = readRepoText('mnemo-web', 'src', 'notes', 'workspace', 'NoteSurface.tsx');

function keysIn(source: string): string[] {
  return [...new Set([...source.matchAll(/t\('NotesEditor', '(Proofing[A-Za-z0-9_.]*)'\)/g)].map((match) => match[1]))];
}

describe('the spelling menu translations', () => {
  const bundle = mergedEnglishBundle();
  const keys = [...keysIn(MENU), ...keysIn(SURFACE)];

  it('finds every key the menu and surface can render', () => {
    expect(keys).toEqual(
      expect.arrayContaining([
        'ProofingSuggestionsLoading',
        'ProofingNoSuggestions',
        'ProofingAddToDictionary',
        'ProofingIgnoreInNote',
        'ProofingPausedNotice',
      ]),
    );
  });

  it.each(keys)('resolves NotesEditor/%s', (key) => {
    expect(resolves(bundle, 'NotesEditor', key), `NotesEditor/${key} is missing from the merged bundle`).toBe(true);
  });
});
