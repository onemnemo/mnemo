import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';

import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu';
import { cn } from '@/lib/utils';

import { SpellingMenuRows } from '../proofing/SpellingMenuRows';
import { caretOffset, clearTitleMarks, setTitleMarks, textRange, titleMarksSupported } from '../proofing/title-marks';
import type { ProofingIssue, ProofingTone } from '../proofing/types';
import type { TitleProofing } from '../proofing/useTitleProofing';
import { useSpellingSuggestions } from '../proofing/useSpellingSuggestions';

/**
 * The note's title, edited in place at the top of the page.
 *
 * The heading is the field: it keeps the exact type the static heading had,
 * holds plain text only, and commits on blur or Enter, with Escape putting the
 * saved title back. Enter also hands the caret to the document, so naming a new
 * note and writing its first line is one run of typing. Clearing the field puts
 * the saved title back rather than renaming the note to nothing; the
 * placeholder only ever shows while the field is being cleared.
 *
 * The text is written into the element outside React's render: a re-render
 * while the field has focus (the save landing, the tree updating) must not
 * replace the node the caret sits in.
 *
 * Flagged words are painted as highlights and open the spelling menu.
 */
export function NoteTitle({
  title,
  placeholder,
  onCommit,
  onEnter,
  elementRef,
  proofing,
  className,
}: {
  title: string;
  placeholder: string;
  onCommit: (title: string) => void;
  /** Called after Enter commits, to move the caret into the document. */
  onEnter?: () => void;
  /** The heading itself, for a caller that moves the caret into it. */
  elementRef?: RefObject<HTMLHeadingElement | null>;
  /** The title's check, or null when the note is not being checked. */
  proofing?: TitleProofing | null;
  className?: string;
}) {
  const ownRef = useRef<HTMLHeadingElement>(null);
  const ref = elementRef ?? ownRef;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || document.activeElement === el) return;
    if (el.textContent !== title) el.textContent = title;
  }, [ref, title]);

  const marksOwner = useRef({}).current;
  const proofingRef = useRef(proofing);
  proofingRef.current = proofing;
  const [open, setOpen] = useState<{ issue: ProofingIssue } | null>(null);
  const target = open?.issue ?? null;
  const keyboardTarget = useRef<ProofingIssue | null>(null);
  const pressed = useRef<ProofingIssue | null>(null);
  const [pressOffWord, setPressOffWord] = useState(false);
  const byKeyboard = useRef(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const spelling = useSpellingSuggestions(target, proofing?.actions ?? null, contentRef, byKeyboard, open);

  // Flagged words, only while the field holds the checked text and the highlight API exists.
  const liveIssues = useCallback((): readonly ProofingIssue[] => {
    const current = proofingRef.current;
    const el = ref.current;
    if (!current || !el || !titleMarksSupported() || current.text === '' || el.textContent !== current.text) return [];
    return current.issues;
  }, [ref]);

  const paint = useCallback(() => {
    const el = ref.current;
    const byTone: Partial<Record<ProofingTone, Range[]>> = {};
    if (el) {
      for (const issue of liveIssues()) {
        const range = textRange(el, issue.start, issue.end);
        if (range) (byTone[issue.tone] ??= []).push(range);
      }
    }
    setTitleMarks(marksOwner, byTone);
  }, [ref, liveIssues, marksOwner]);

  useLayoutEffect(() => {
    paint();
  }, [paint, proofing, title]);
  useLayoutEffect(() => () => clearTitleMarks(marksOwner), [marksOwner]);

  const issueAtPoint = (x: number, y: number): ProofingIssue | null => {
    const el = ref.current;
    if (!el) return null;
    for (const issue of liveIssues()) {
      const rects = textRange(el, issue.start, issue.end)?.getClientRects?.();
      for (let i = 0; rects && i < rects.length; i += 1) {
        const rect = rects[i];
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return issue;
      }
    }
    return null;
  };

  const onContextMenu = (event: ReactMouseEvent) => {
    if (!proofingRef.current) return;
    const fromKeyboard = keyboardTarget.current;
    keyboardTarget.current = null;
    pressed.current = null;
    byKeyboard.current = fromKeyboard !== null;
    const found = fromKeyboard ?? issueAtPoint(event.clientX, event.clientY);
    setOpen(found ? { issue: found } : null);
    // Radix opens unless the event is answered, so a press off a flagged word stays shut.
    if (found === null) event.preventDefault();
  };

  // A long press opens the menu for the word under it, and a press off a word disables the trigger for its length.
  const onPointerDown = (event: ReactPointerEvent) => {
    if (event.pointerType === 'mouse') return;
    pressed.current = issueAtPoint(event.clientX, event.clientY);
    byKeyboard.current = false;
    setPressOffWord(pressed.current === null);
  };
  const endPress = () => setPressOffWord(false);

  const onOpenChange = (next: boolean) => {
    if (!next) return setOpen(null);
    const word = pressed.current;
    pressed.current = null;
    if (word) setOpen((current) => current ?? { issue: word });
  };

  const openFromKeyboard = (): boolean => {
    const el = ref.current;
    const offset = el ? caretOffset(el) : null;
    if (!el || offset === null) return false;
    const issue = liveIssues().find((candidate) => offset >= candidate.start && offset <= candidate.end);
    if (!issue) return false;
    const rect = textRange(el, issue.start, issue.end)?.getBoundingClientRect();
    keyboardTarget.current = issue;
    el.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: rect?.left ?? 0,
        clientY: rect?.bottom ?? 0,
      }),
    );
    return true;
  };

  const commit = () => {
    const el = ref.current;
    if (!el) return;
    const next = (el.textContent ?? '').trim();
    // Clearing the field is not a rename, the same rule the rename dialog keeps:
    // the saved title comes back rather than an empty one going out.
    if (next === '') {
      el.textContent = title;
      paint();
      return;
    }
    if (next !== title.trim()) onCommit(next);
  };

  // Insert through the browser so the swap is one undo step, then save it like any other edit.
  const replaceWord = (issue: ProofingIssue, replacement: string) => {
    const el = ref.current;
    if (!el || liveIssues().length === 0) return;
    const text = el.textContent ?? '';
    if (text.slice(issue.start, issue.end) !== issue.text) return;
    const range = textRange(el, issue.start, issue.end);
    if (!range) return;
    el.focus();
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    const done =
      typeof document.execCommand === 'function' &&
      (replacement === '' ? document.execCommand('delete') : document.execCommand('insertText', false, replacement));
    if (!done) el.textContent = text.slice(0, issue.start) + replacement + text.slice(issue.end);
    paint();
    commit();
  };

  const resolveWord = (work: Promise<void>) => {
    // The word stays marked when the write fails, which is the honest report.
    work.catch(() => undefined);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLHeadingElement>) => {
    const opensMenu =
      !event.nativeEvent.isComposing &&
      !event.ctrlKey &&
      !event.metaKey &&
      ((event.key === 'Enter' && event.altKey && !event.shiftKey) ||
        (event.key === 'F10' && event.shiftKey && !event.altKey));
    if (opensMenu && openFromKeyboard()) {
      event.preventDefault();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
      ref.current?.blur();
      onEnter?.();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      const el = ref.current;
      if (el) el.textContent = title;
      paint();
      ref.current?.blur();
    }
  };

  const field = (
    <h1
      ref={ref}
      // Plain text only, so a rich paste cannot land markup in a field the app reads as text.
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      data-placeholder={placeholder}
      onBlur={commit}
      onInput={paint}
      onKeyDown={onKeyDown}
      className={cn(
        'mt-1 cursor-text text-[2.5rem] font-bold leading-[1.15] tracking-[-0.03em] text-text-primary outline-none',
        'empty:before:pointer-events-none empty:before:text-ink-3 empty:before:content-[attr(data-placeholder)]',
        className,
      )}
    />
  );

  // The wrapper stays in place when proofing turns on or off, so the focused field is never remounted.
  return (
    <ContextMenu onOpenChange={onOpenChange}>
      <ContextMenuTrigger
        asChild
        disabled={pressOffWord || !proofing}
        onContextMenu={onContextMenu}
        onPointerDown={onPointerDown}
        onPointerUp={endPress}
        onPointerCancel={endPress}
      >
        {field}
      </ContextMenuTrigger>
      {proofing ? (
        <ContextMenuContent contentRef={contentRef}>
          {target ? (
            <SpellingMenuRows
              state={spelling}
              separator={false}
              onChoose={(replacement) => replaceWord(target, replacement)}
              onAdd={() => resolveWord(proofing.actions.addToDictionary(target))}
              onIgnore={() => resolveWord(proofing.actions.ignoreInNote(target))}
            />
          ) : null}
        </ContextMenuContent>
      ) : null}
    </ContextMenu>
  );
}
