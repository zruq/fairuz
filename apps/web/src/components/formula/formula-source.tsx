import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import katex from 'katex';
import {
  Fragment,
  type KeyboardEvent,
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { dirOf } from '../../i18n/i18n.ts';
import { isFindShortcut, MOD } from '../../lib/shortcuts.ts';
import { Button } from '../ui/button.tsx';
import { CheckIcon } from '../ui/icons.tsx';
import { Floating } from './floating.tsx';
import { findCommands, type LatexCommand } from './latex-commands.ts';
import {
  closeBrace,
  commandBefore,
  deleteBraces,
  environmentAround,
  insertCommand,
  type LatexEdit,
  newRow,
  nextStop,
  openBrace,
  pastedLatex,
  previousStop,
  type Selected,
} from './latex-edit.ts';
import { isCommand, type LatexProblem } from './latex-reading.ts';
import { type LatexOutline, latexOutline } from './latex-source.ts';

/** How long a slip may stand before it is named: until then it is only half-written. */
const PROBLEM_DELAY_MS = 600;

/** Where the caret goes in the text around the formula. */
export type Leaving = 'before' | 'after';

export interface FormulaSourceHandle {
  select: (selected: Selected) => void;
}

/** The LaTeX of a formula: its parts in color, what is missing filled in, and commands to pick. */
export function FormulaSource({
  ref,
  value,
  slash,
  selected,
  problem,
  label,
  placeholder,
  onChange,
  onSelect,
  onDone,
  onCancel,
}: {
  ref: Ref<FormulaSourceHandle>;
  value: string;
  /** Where a `\` was typed that has no name yet. */
  slash: number | null;
  selected: Selected;
  problem: LatexProblem | null;
  label: string;
  placeholder: string;
  onChange: (value: string, caret: number) => void;
  onSelect: (selected: Selected) => void;
  onDone: (leaving: Leaving) => void;
  onCancel: () => void;
}) {
  const { t, i18n } = useLingui();
  const id = useId();
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const outline = useMemo(() => latexOutline(value, slash), [value, slash]);
  const caret = selected.end;
  const isRange = selected.start !== selected.end;

  // Commands are offered while one is being typed, not when the caret only passes by.
  const [typedAt, setTypedAt] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const typing = !isRange && typedAt === caret ? commandBefore(value, caret) : null;
  const typedName = typing?.name ?? null;
  const commands = useMemo(() => (typedName ? findCommands(typedName) : []), [typedName]);
  const isListOpen = typing !== null && commands.length > 0;
  // What is a command already stays, until another one is chosen: `\in` is not the start of `\int`.
  useEffect(() => {
    const isListed = commands[0]?.name === typedName;
    setActive(!isListed && typedName && isCommand(typedName) ? -1 : 0);
  }, [typedName, commands]);

  const named = useSettled(
    problem && typing && problem.kind === 'command' && problem.to === caret ? null : problem,
  );

  useImperativeHandle(ref, () => ({ select }), []);

  function select({ start, end }: Selected) {
    const area = areaRef.current;
    if (!area) return;
    area.focus({ preventScroll: true });
    area.setSelectionRange(start, end);
    onSelect({ start, end });
  }

  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    const read = () => {
      if (document.activeElement !== area) return;
      onSelect({ start: area.selectionStart, end: area.selectionEnd });
    };
    document.addEventListener('selectionchange', read);
    return () => document.removeEventListener('selectionchange', read);
  }, [onSelect]);

  /** Writes as if it was typed, so that undo takes it back. */
  function apply(edit: LatexEdit) {
    const area = areaRef.current;
    if (!area) return;
    if (edit.from !== edit.to || edit.text) {
      area.setSelectionRange(edit.from, edit.to);
      document.execCommand(edit.text ? 'insertText' : 'delete', false, edit.text);
    }
    select(edit.select);
  }

  function pick({ insert }: LatexCommand) {
    if (!typing) return;
    apply(insertCommand(value, typing.from, caret, insert));
    setTypedAt(null);
  }

  /** Edits that stand for a key; without one the key does what it always does. */
  function editFor(e: KeyboardEvent, now: Selected): LatexEdit | null {
    // On many keyboards a brace is written with Option or AltGr, which can count as Ctrl and Alt.
    if (e.metaKey || (e.ctrlKey && !e.altKey)) return null;
    if (e.key === '{') return openBrace(value, now);
    if (e.key === '}') return closeBrace(value, outline, now);
    if (e.altKey) return null;
    if (e.key === 'Backspace') return deleteBraces(value, now);
    if (e.key === 'Tab') {
      const stop = (e.shiftKey ? previousStop : nextStop)(value, outline, now.end);
      return stop === null
        ? null
        : { from: stop, to: stop, text: '', select: { start: stop, end: stop } };
    }
    return null;
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // The editor around, and what is around that, have keys of their own.
    if (isFindShortcut(e.nativeEvent)) return;
    e.stopPropagation();
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const isMod = e.ctrlKey || e.metaKey;
    // The field itself knows first where a key before this one has put the caret.
    const { selectionStart: start, selectionEnd: end } = e.currentTarget;
    const isCaret = start === end;
    if (isListOpen && isCaret && end === caret && !isMod && !e.shiftKey && !e.altKey) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const { length } = commands;
        if (e.key === 'ArrowDown') setActive((i) => (i + 1) % length);
        else setActive((i) => (i > 0 ? i : length) - 1);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setTypedAt(null);
        return;
      }
      const picked = commands[active];
      // Written out already, it is not in the way of what the key does otherwise.
      if ((e.key === 'Enter' || e.key === 'Tab') && picked && picked.insert !== typedName) {
        e.preventDefault();
        pick(picked);
        return;
      }
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isMod && environmentAround(outline, end)) apply(newRow(value, { start, end }));
      else onDone('after');
    } else if (e.key === 'ArrowLeft' && isCaret && end === 0 && !isMod && !e.shiftKey) {
      e.preventDefault();
      onDone('before');
    } else if (e.key === 'ArrowRight' && isCaret && end === value.length && !isMod && !e.shiftKey) {
      e.preventDefault();
      onDone('after');
    } else {
      const edit = editFor(e, { start, end });
      if (!edit) return;
      e.preventDefault();
      apply(edit);
      if (edit.text) setTypedAt(edit.select.end);
    }
  }

  const messageId = `${id}message`;
  const listId = `${id}list`;
  const anchor = `--formula-word${id.replace(/[^\w-]/g, '')}`;
  const doneKeys = environmentAround(outline, caret) ? `${MOD}Enter` : 'Enter';

  return (
    // Around it is a formula, which runs from left to right in every language.
    <span className="formula-writing" dir={dirOf(i18n.locale)}>
      <span className="formula-source fairuz-field">
        <span className="formula-source-text" dir="ltr">
          <span aria-hidden className="formula-source-colors">
            <SourceColors
              value={value}
              outline={outline}
              caret={isRange ? null : caret}
              problem={named}
              word={isListOpen ? typing.from : null}
              anchor={anchor}
            />
            {/* The last line has a height of its own only with something in it. */}
            {'\u200B'}
          </span>
          <textarea
            ref={areaRef}
            dir="ltr"
            rows={1}
            value={value}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            placeholder={placeholder}
            aria-label={label}
            className="font-mono"
            aria-describedby={named ? messageId : undefined}
            aria-invalid={named ? true : undefined}
            aria-autocomplete="list"
            aria-controls={isListOpen ? listId : undefined}
            aria-activedescendant={isListOpen && active >= 0 ? `${listId}-${active}` : undefined}
            onChange={(e) => {
              onChange(e.target.value, e.target.selectionEnd);
              setTypedAt(e.target.selectionEnd);
              onSelect({ start: e.target.selectionStart, end: e.target.selectionEnd });
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text/plain');
              const latex = pastedLatex(text);
              if (latex === text) return;
              e.preventDefault();
              const { selectionStart: from, selectionEnd: to } = e.currentTarget;
              const end = from + latex.length;
              apply({ from, to, text: latex, select: { start: end, end } });
            }}
            onKeyDown={onKeyDown}
          />
        </span>
      </span>
      <Button
        variant="primary"
        icon={<CheckIcon size={15} />}
        aria-label={t({ message: 'Done', context: 'finish editing' })}
        title={t({
          message: `Done (${ph({ shortcut: doneKeys })})`,
          context: 'finish editing',
          comment: 'shortcut is a key or keys, such as Enter or Ctrl+Enter',
        })}
        onClick={() => onDone('after')}
      />
      {named ? (
        <span id={messageId} role="status" className="formula-problem">
          <ProblemText problem={named} />
        </span>
      ) : null}
      {isListOpen ? (
        <CommandList
          id={listId}
          anchor={anchor}
          commands={commands}
          active={active}
          onActive={setActive}
          onPick={pick}
        />
      ) : null}
    </span>
  );
}

/** The value once it has stood for a moment; nothing at once when there is nothing. */
function useSettled(problem: LatexProblem | null): LatexProblem | null {
  const [settled, setSettled] = useState<LatexProblem | null>(null);
  const key = problem ? `${problem.kind} ${problem.from} ${problem.to} ${problem.text}` : '';
  const problemRef = useRef(problem);
  problemRef.current = problem;
  useEffect(() => {
    if (!key) {
      setSettled(null);
      return;
    }
    const timer = window.setTimeout(() => setSettled(problemRef.current), PROBLEM_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [key]);
  return problem ? settled : null;
}

function ProblemText({ problem }: { problem: LatexProblem }) {
  const { text } = problem;
  if (problem.kind === 'command') {
    return (
      <Trans comment="In a LaTeX formula; text is a command such as \foo">
        There is no command <bdi className="font-mono">{text}</bdi>
      </Trans>
    );
  }
  if (problem.kind === 'environment') {
    return (
      <Trans comment="In a LaTeX formula; text is what is in \begin{…}, such as pmatrix">
        There is no environment <bdi className="font-mono">{text}</bdi>
      </Trans>
    );
  }
  if (problem.kind === 'brace') {
    return (
      <Trans comment="In a LaTeX formula; text is a closing brace">
        This <bdi className="font-mono">{text}</bdi> closes nothing
      </Trans>
    );
  }
  return <Trans comment="In a LaTeX formula, about the marked part">This can’t be drawn</Trans>;
}

/** The source in color, under the text field, whose own letters are not seen. */
function SourceColors({
  value,
  outline,
  caret,
  problem,
  word,
  anchor,
}: {
  value: string;
  outline: LatexOutline;
  caret: number | null;
  problem: LatexProblem | null;
  /** Where the command starts that the list of commands stands under. */
  word: number | null;
  anchor: string;
}) {
  // The braces the caret is in, or right beside.
  const pair =
    caret === null
      ? undefined
      : outline.parts.find(
          ({ from, to, environment }) =>
            environment === null && from - 1 <= caret && caret <= to + 1 && value[to] === '}',
        );
  return outline.tokens.map(({ kind, from, to, text }) => {
    const isPaired = pair && (from === pair.from - 1 || from === pair.to);
    const isWrong = problem && from < problem.to && to > problem.from;
    if (kind === 'space' || (kind === 'text' && !isWrong && from !== word)) {
      return <Fragment key={from}>{text}</Fragment>;
    }
    return (
      <span
        key={from}
        data-kind={kind}
        data-paired={isPaired || undefined}
        data-wrong={isWrong || undefined}
        style={from === word ? { anchorName: anchor } : undefined}
      >
        {text}
      </span>
    );
  });
}

const samples = new Map<string, string>();
function sampleOf({ sample }: LatexCommand): string {
  let html = samples.get(sample);
  if (html === undefined) {
    html = katex.renderToString(sample, { throwOnError: false, strict: false, output: 'html' });
    samples.set(sample, html);
  }
  return html;
}

function CommandList({
  id,
  anchor,
  commands,
  active,
  onActive,
  onPick,
}: {
  id: string;
  anchor: string;
  commands: readonly LatexCommand[];
  active: number;
  onActive: (index: number) => void;
  onPick: (command: LatexCommand) => void;
}) {
  const { t } = useLingui();
  const listRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const row = listRef.current?.children[active];
    row?.scrollIntoView({ block: 'nearest' });
  }, [active, commands]);
  return (
    <Floating anchor={anchor} className="formula-commands">
      <span
        ref={listRef}
        id={id}
        role="listbox"
        aria-label={t({ message: 'Commands', context: 'LaTeX' })}
        className="formula-commands-list"
      >
        {commands.map((command, i) => (
          <button
            key={command.name}
            id={`${id}-${i}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={i === active}
            data-highlighted={i === active || undefined}
            className="fairuz-row"
            onMouseMove={() => {
              if (i !== active) onActive(i);
            }}
            onClick={() => onPick(command)}
          >
            <span
              aria-hidden
              className="formula-sample"
              dangerouslySetInnerHTML={{ __html: sampleOf(command) }}
            />
            <span dir="ltr" className="formula-command-name">
              {command.name}
            </span>
          </button>
        ))}
      </span>
    </Floating>
  );
}
