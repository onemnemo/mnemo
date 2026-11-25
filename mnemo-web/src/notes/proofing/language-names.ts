/**
 * What a proofing language is called, in the reader's own language.
 *
 * The names come from `Intl.DisplayNames` in the app's UI language, so a
 * dictionary a person adds from a file is named the same way as a bundled one.
 * The host's English name is the fallback when the runtime has no entry.
 */

import type { ProofingLanguage } from './types';

/** Names a language and its region. `labelOf` and the menus read through this. */
export interface LanguageNamer {
  name(language: ProofingLanguage): string;
  region(language: ProofingLanguage): string;
}

const REGION_SUBTAG = /^(?:[A-Za-z]{2}|\d{3})$/;

function displayNames(locale: string, type: 'language' | 'region'): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames([locale], { type });
  } catch {
    return null;
  }
}

function lookup(names: Intl.DisplayNames | null, code: string): string | null {
  if (!names) return null;
  try {
    const value = names.of(code);
    return value && value !== code ? value : null;
  } catch {
    return null;
  }
}

export function createLanguageNamer(locale: string): LanguageNamer {
  const languages = displayNames(locale, 'language');
  const regions = displayNames(locale, 'region');
  return {
    name: (language) => {
      const found = lookup(languages, language.id.split('-')[0]);
      return found ? found.charAt(0).toLocaleUpperCase(locale) + found.slice(1) : language.name;
    },
    region: (language) => {
      const subtag = language.id.split('-').slice(1).find((part) => REGION_SUBTAG.test(part));
      return (subtag && lookup(regions, subtag.toUpperCase())) ?? language.region;
    },
  };
}

/**
 * A language's name, with the region appended only when that is what tells two
 * entries apart.
 *
 * Every call site passes the whole catalogue, so one language reads the same in
 * the page, the dialog and the note menu. Told apart on the translated names,
 * since two languages that share a name in one UI language need not share one
 * in the next.
 */
export function labelOf(
  language: ProofingLanguage,
  pool: readonly ProofingLanguage[],
  namer: LanguageNamer,
): string {
  const name = namer.name(language);
  const region = namer.region(language);
  if (region.length === 0) return name;
  const shared = pool.some((other) => other.id !== language.id && namer.name(other) === name);
  return shared ? `${name} (${region})` : name;
}
