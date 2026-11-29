import { describe, expect, it } from 'vitest';

import { mergedEnglishBundle, resolves } from '@/i18n/test-bundle';

const CODE_KEYS = [
  'CodeLanguage',
  'CodeLanguageSearch',
  'CodeCopy',
  'CodeCopyLabel',
  'CodeCopiedLabel',
  'CodeOptions',
  'CodeCaption',
  'CodeCaptionPlaceholder',
  'CodeWrap',
  'CodeLineNumbers',
  'CodeShowAll',
  'CodeShowLess',
] as const;

describe('code block translations', () => {
  const bundle = mergedEnglishBundle();

  it.each(CODE_KEYS)('resolves NotesEditor/%s', (key) => {
    expect(resolves(bundle, 'NotesEditor', key), `NotesEditor/${key} is missing`).toBe(true);
  });

  it('keeps the line count placeholder in the fold label', () => {
    expect(bundle.NotesEditor?.CodeShowAll ?? '').toContain('{0}');
  });
});
