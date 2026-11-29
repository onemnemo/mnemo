import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { MenuCheckItem, MenuItem, MenuSeparator, MenuSubMenu } from '@/components/ui/menu';
import { useT } from '@/i18n/useT';

import type { ProofingClient } from '../proofing/client';
import { labelOf } from '../proofing/language-names';
import {
  PROOFING_STATUS_KEY,
  proofingClient,
  useInvalidateProofing,
  useProofingNoteIgnores,
  useProofingStatus,
} from '../proofing/status';
import type { NoteProofingChoice, ProofingStatus } from '../proofing/types';
import { useLanguageNamer } from '../proofing/useLanguageNamer';
import {
  menuLanguages,
  noteLanguageChoice,
  noteLanguageState,
  tickedLanguageIds,
} from './note-language-menu';

export function NoteLanguageMenu({
  noteId,
  onManageIgnores,
  client = proofingClient,
}: {
  noteId: string;
  /** Owned by the pane because a menu unmounts its own contents. */
  onManageIgnores: () => void;
  client?: Pick<ProofingClient, 'setNoteLanguages'>;
}) {
  const t = useT();
  const nt = (key: string) => t('Notes', key);
  const namer = useLanguageNamer();
  const { data: status } = useProofingStatus(noteId);
  const ignored = useProofingNoteIgnores(noteId).data?.words.length;
  const invalidate = useInvalidateProofing();
  const queryClient = useQueryClient();

  // The menu holds its own choice while a write is outstanding because the status lags behind.
  const [choice, setChoice] = useState<NoteProofingChoice | null>(null);
  const outstanding = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const state = noteLanguageState(status, choice);
  const ticked = tickedLanguageIds(state);
  const mode = state.choice.mode;
  const listed = menuLanguages(state);

  const write = (next: NoteProofingChoice) => {
    setChoice(next);
    outstanding.current += 1;
    // Writes run in series since the second composes on the first.
    queue.current = queue.current.then(() =>
      client
        .setNoteLanguages(noteId, next)
        .then((note) => {
          queryClient.setQueryData<ProofingStatus>([...PROOFING_STATUS_KEY, noteId], (current) =>
            current ? { ...current, note } : current,
          );
        })
        // A refused write leaves the stored choice alone so the refetch restores the truth.
        .catch(() => {})
        .finally(() => {
          outstanding.current -= 1;
          if (outstanding.current === 0) setChoice(null);
          invalidate();
        }),
    );
  };

  return (
    <MenuSubMenu
      label={nt('SpellingLanguage')}
      icon="common/spell-check"
      hint={status && state.choice.mode === 'off' ? nt('SpellingOff') : undefined}
    >
      {listed.map((language) => (
        <MenuCheckItem
          key={language.id}
          checked={ticked.includes(language.id)}
          closeOnSelect={false}
          onSelect={() => write(noteLanguageChoice(state, language.id))}
        >
          {labelOf(language, listed, namer)}
        </MenuCheckItem>
      ))}
      <MenuSeparator />
      <MenuCheckItem
        checked={mode === 'off'}
        onSelect={() => {
          if (mode !== 'off') write({ mode: 'off' });
        }}
      >
        {nt('SpellingOffForNote')}
      </MenuCheckItem>
      {mode !== 'default' && (
        <MenuItem onSelect={() => write({ mode: 'default' })}>{nt('SpellingSameAsSettings')}</MenuItem>
      )}
      <MenuSeparator />
      <MenuItem onSelect={onManageIgnores} hint={ignored === undefined || ignored === 0 ? undefined : String(ignored)}>
        {nt('SpellingManageIgnored')}
      </MenuItem>
    </MenuSubMenu>
  );
}
