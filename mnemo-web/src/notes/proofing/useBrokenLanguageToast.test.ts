import { beforeEach, describe, expect, it } from 'vitest';

import { proofingLanguage } from './fixtures';
import { resetBrokenLanguageToasts, takeNewlyBroken } from './useBrokenLanguageToast';

beforeEach(resetBrokenLanguageToasts);

describe('announcing a broken language', () => {
  const broken = proofingLanguage('es-ES', 'broken');

  it('reports a broken language that is in use', () => {
    expect(takeNewlyBroken([proofingLanguage('en-US', 'ready'), broken], ['en-US', 'es-ES'])).toEqual([broken]);
  });

  it('says nothing twice for the same revision', () => {
    takeNewlyBroken([broken], ['es-ES']);
    expect(takeNewlyBroken([broken], ['es-ES'])).toEqual([]);
  });

  it('says it again when the dictionary is replaced and breaks again', () => {
    takeNewlyBroken([broken], ['es-ES']);
    const replaced = { ...broken, revision: '2' };
    expect(takeNewlyBroken([replaced], ['es-ES'])).toEqual([replaced]);
  });

  it('ignores a broken language nobody is using', () => {
    expect(takeNewlyBroken([broken], ['en-US'])).toEqual([]);
  });
});
