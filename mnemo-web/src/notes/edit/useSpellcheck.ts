// The browser checker stays off so Mnemo's proofing marks are the only spelling marks.
export function useSpellcheck(language?: string): { spellCheck: boolean; lang: string } {
  return { spellCheck: false, lang: language ?? 'en' };
}
