import { describe, expect, it } from 'vitest';

import type { NoteProofingChoice, ProofingLanguage, ProofingStatus } from '../proofing/types';

import {
  menuLanguages,
  noteLanguageChoice,
  noteLanguageIds,
  noteLanguageState,
  sameLanguages,
  storedChoice,
  tickedLanguageIds,
  type NoteLanguageState,
} from './note-language-menu';


// Names as the host sent them, so the labels under test do not depend on the runtime's locale data.

function language(id: string, name: string, region: string): ProofingLanguage {
  return {
    id,
    name,
    region,
    state: 'ready',
    source: 'bundled',
    removable: false,
    revision: '1',
  };
}

const ENGLISH = language('en-US', 'English', 'United States');
const SPANISH = language('es-ES', 'Spanish', 'Spain');
const GERMAN = language('de-DE', 'German', 'Germany');

const CATALOGUE = [ENGLISH, SPANISH, GERMAN];

function state(
  choice: NoteProofingChoice,
  active: readonly string[] = ['en-US'],
  catalogue: readonly ProofingLanguage[] = CATALOGUE,
): NoteLanguageState {
  return { choice, active, catalogue };
}

describe('the state the menu draws', () => {
  it('reads a note with no override as following the defaults', () => {
    expect(storedChoice(undefined)).toEqual({ mode: 'default' });
    expect(storedChoice({ mode: 'default', languages: [], effective: ['en-US'] })).toEqual({
      mode: 'default',
    });
  });

  it("carries a note's own list through", () => {
    expect(storedChoice({ mode: 'custom', languages: ['es-ES'], effective: ['es-ES'] })).toEqual({
      mode: 'custom',
      languages: ['es-ES'],
    });
  });

  it('takes the choice the menu is holding over the stored one', () => {
    const status: ProofingStatus = {
      enabled: true,
      active: ['en-US'],
      languages: CATALOGUE,
      personalWordCount: 0,
      note: { mode: 'default', languages: [], effective: ['en-US'] },
    };
    expect(noteLanguageState(status).choice).toEqual({ mode: 'default' });
    expect(noteLanguageState(status, { mode: 'off' }).choice).toEqual({ mode: 'off' });
  });

  it('has nothing to offer before the status arrives', () => {
    const empty = noteLanguageState(undefined);
    expect(menuLanguages(empty)).toEqual([]);
    expect(empty.active).toEqual([]);
    expect(empty.choice).toEqual({ mode: 'default' });
  });
});

describe('the languages the menu offers', () => {
  it('lists the defaults in their order', () => {
    expect(menuLanguages(state({ mode: 'default' }, ['es-ES', 'en-US'])).map((entry) => entry.id)).toEqual([
      'es-ES',
      'en-US',
    ]);
  });

  it('adds a language the note uses that the defaults do not name', () => {
    const custom = state({ mode: 'custom', languages: ['en-US', 'de-DE'] });
    expect(menuLanguages(custom).map((entry) => entry.id)).toEqual(['en-US', 'de-DE']);
  });

  it('leaves out a language the catalogue no longer lists', () => {
    const custom = state({ mode: 'custom', languages: ['en-US', 'nb-NO'] });
    expect(menuLanguages(custom).map((entry) => entry.id)).toEqual(['en-US']);
  });

  it('does not list a language nobody uses', () => {
    expect(menuLanguages(state({ mode: 'default' })).map((entry) => entry.id)).not.toContain('de-DE');
  });
});

describe('what is ticked', () => {
  it('is the defaults on a note that follows them', () => {
    expect(noteLanguageIds(state({ mode: 'default' }, ['en-US', 'es-ES']))).toEqual(['en-US', 'es-ES']);
  });

  it("is the note's own list when it has one", () => {
    expect(noteLanguageIds(state({ mode: 'custom', languages: ['es-ES'] }))).toEqual(['es-ES']);
  });

  it('is nothing on a note that is off', () => {
    expect(noteLanguageIds(state({ mode: 'off' }))).toEqual([]);
  });

  it('leaves out an id the catalogue does not list', () => {
    expect(tickedLanguageIds(state({ mode: 'custom', languages: ['es-ES', 'nb-NO'] }))).toEqual(['es-ES']);
  });
});

describe('comparing with the defaults', () => {
  it('ignores order', () => {
    expect(sameLanguages(['en-US', 'es-ES'], ['es-ES', 'en-US'])).toBe(true);
  });

  it('tells a different set apart', () => {
    expect(sameLanguages(['en-US'], ['en-US', 'es-ES'])).toBe(false);
    expect(sameLanguages([], ['en-US'])).toBe(false);
  });
});

describe('what a tick writes', () => {
  it('copies the defaults before adding to them', () => {
    expect(noteLanguageChoice(state({ mode: 'default' }), 'es-ES')).toEqual({
      mode: 'custom',
      languages: ['en-US', 'es-ES'],
    });
  });

  it('pins the rest when one default language is unticked', () => {
    expect(noteLanguageChoice(state({ mode: 'default' }, ['en-US', 'es-ES']), 'en-US')).toEqual({
      mode: 'custom',
      languages: ['es-ES'],
    });
  });

  it('adds to the note own list', () => {
    expect(noteLanguageChoice(state({ mode: 'custom', languages: ['es-ES'] }), 'de-DE')).toEqual({
      mode: 'custom',
      languages: ['es-ES', 'de-DE'],
    });
  });

  it('composes a second tick on the first when given the first as the choice', () => {
    const first = noteLanguageChoice(state({ mode: 'default' }), 'es-ES');
    expect(noteLanguageChoice(state(first), 'en-US')).toEqual({ mode: 'custom', languages: ['es-ES'] });
  });

  it('writes off when the last language is unticked', () => {
    expect(noteLanguageChoice(state({ mode: 'custom', languages: ['es-ES'] }), 'es-ES')).toEqual({
      mode: 'off',
    });
    expect(noteLanguageChoice(state({ mode: 'default' }), 'en-US')).toEqual({ mode: 'off' });
  });

  it('turns a note back on with only the language that was ticked', () => {
    expect(noteLanguageChoice(state({ mode: 'off' }), 'es-ES')).toEqual({
      mode: 'custom',
      languages: ['es-ES'],
    });
  });

  it('writes default when the list equals the defaults', () => {
    expect(noteLanguageChoice(state({ mode: 'off' }), 'en-US')).toEqual({ mode: 'default' });
    expect(noteLanguageChoice(state({ mode: 'custom', languages: ['es-ES'] }, ['en-US', 'es-ES']), 'en-US')).toEqual({
      mode: 'default',
    });
  });

  it('compares as a set, whatever order the ticks came in', () => {
    const custom = state({ mode: 'custom', languages: ['es-ES'] }, ['en-US', 'es-ES']);
    expect(noteLanguageChoice(custom, 'en-US')).toEqual({ mode: 'default' });
  });
});
