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
import { isComposingKey } from '@/lib/composing';
import { cn } from '@/lib/utils';

import { SpellingMenuRows } from '../proofing/SpellingMenuRows';
import { caretOffset, clearTitleMarks, setTitleMarks, textRange, titleMarksSupported } from '../proofing/title-marks';
import type { ProofingIssue, ProofingTone } from '../proofing/types';
import type { TitleProofing } from '../proofing/useTitleProofing';
import { useSpellingSuggestions } from '../proofing/useSpellingSuggestions';

/** The text is written outside React's render so a re-render never moves the caret. */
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
  onEnter?: () => void;
  elementRef?: RefObject<HTMLHeadingElement | null>;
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
    // Radix opens unless the event is answered so a press off a flagged word stays shut.
    if (found === null) event.preventDefault();
  };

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

  // What counts as untouched text: the field's text as it took focus, or what it last committed.
  // The field's own text, since a save of it may not have come back as the title yet.
  const baseline = useRef<{ text: string; title: string } | null>(null);
  const startEdit = () => {
    baseline.current = { text: (ref.current?.textContent ?? '').trim(), title };
  };

  const commit = () => {
    const el = ref.current;
    if (!el) return;
    const next = (el.textContent ?? '').trim();
    if (next === '') el.replaceChildren();
    const start = baseline.current;
    // The title was renamed elsewhere while this field was focused, and nothing was typed here.
    if (start && next === start.text && title !== start.title) {
      if (el.textContent !== title) {
        el.textContent = title;
        startEdit();
        paint();
      }
      return;
    }
    // Text typed here is saved even when it matches a title that is about to be replaced.
    if (next !== title.trim() || (start && next !== start.text)) onCommit(next);
    baseline.current = { text: next, title };
  };

  // Set while Enter lets go of the field, whose text it has already saved.
  const committed = useRef(false);

  // Insert through the browser so the swap is one undo step and saves like any edit.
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
    work.catch(() => undefined);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLHeadingElement>) => {
    if (isComposingKey(event)) return;
    const opensMenu =
      !event.ctrlKey &&
      !event.metaKey &&
      ((event.key === 'Enter' && event.altKey && !event.shiftKey) ||
        (event.key === 'F10' && event.shiftKey && !event.altKey));
    if (opensMenu && openFromKeyboard()) {
      event.preventDefault();
      return;
    }
    // With Ctrl or Cmd, Return is a shortcut of the page or panel around the title.
    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      commit();
      committed.current = true;
      ref.current?.blur();
      committed.current = false;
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
      // Plain text only so a rich paste cannot put markup in a field the app reads as text.
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      data-placeholder={placeholder}
      onFocus={startEdit}
      onBlur={() => {
        if (!committed.current) commit();
      }}
      onInput={() => {
        const el = ref.current;
        // Deleting everything can leave a <br> behind, which hides the placeholder.
        if (el && el.textContent === '' && el.firstChild) el.replaceChildren();
        paint();
      }}
      onKeyDown={onKeyDown}
      className={cn(
        'mt-1 cursor-text text-[2.5rem] font-bold leading-[1.15] tracking-[-0.03em] outline-none',
        'text-ink empty:before:pointer-events-none empty:before:text-ink-4 empty:before:content-[attr(data-placeholder)]',
        className,
      )}
    />
  );

  // The wrapper keeps the focused field from being remounted when proofing turns on or off.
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
