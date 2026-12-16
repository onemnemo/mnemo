import { describe, expect, it } from 'vitest';

import type { SlashEntry } from '../registry/build';
import { buildRows } from './rows';
import { matchesQuery } from './search';

const checklist: SlashEntry = {
  label: 'Checklist',
  description: 'ChecklistDescription',
  icon: 'notes/todo',
  group: 'text',
  nodeName: 'checklistItem',
  aliasKeys: ['Todo'],
  insert: () => undefined,
};

describe('slash rows', () => {
  it('finds a row by the translated name of an alias key', () => {
    const words: Record<string, string> = { Checklist: 'Sjekkliste', Todo: 'Oppgave' };
    const [row] = buildRows([checklist], (key) => words[key] ?? key);
    expect(row.label).toBe('Sjekkliste');
    expect(matchesQuery(row.candidates, 'oppg')).toBe(true);
    expect(matchesQuery(row.candidates, 'zzz')).toBe(false);
  });
});
