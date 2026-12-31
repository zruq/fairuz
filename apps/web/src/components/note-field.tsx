import { Trans, useLingui } from '@lingui/react/macro';
import { appendNoteLine, noteHasLine } from '@fairuz/contracts';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useFormatters } from '../i18n/format.ts';
import type { LearnerNote, LearnerNoteState } from '../state/learner-note.ts';
import './note-field.css';
import { RichField } from './rich-field/rich-field.tsx';
import { Button } from './ui/button.tsx';
import { PlusIcon } from './ui/icons.tsx';
import { OtherVersion } from './ui/other-version.tsx';

interface NoteFieldProps {
  note: LearnerNote;
  state: LearnerNoteState;
  /** The most that can be saved. */
  maxChars: number;
  /** How much of it the tutor reads, when that is less. */
  readChars?: number;
  label: string;
  /** The id of words that say more about it. */
  describedBy?: string;
  placeholder: string;
  /** As high as so many lines at least. */
  minRows?: number;
  /** Ready-made ones, offered below it. */
  lines?: readonly string[];
  /** Asks which version to keep, when it was changed elsewhere meanwhile. */
  conflict: ReactNode;
  /** Over that other version. */
  theirs: ReactNode;
}

/** Something the learner tells the tutor, which saves itself. */
export function NoteField(props: NoteFieldProps) {
  const { text, saved } = props.state;
  // The editor starts from the saved text, so it waits for it.
  return text !== null && saved ? (
    <Editor {...props} text={text} />
  ) : (
    <div aria-hidden className={props.lines ? 'h-74' : 'h-16'} />
  );
}

function Editor({
  note,
  text,
  state,
  maxChars,
  readChars = maxChars,
  label,
  describedBy,
  placeholder,
  minRows = 6,
  lines = [],
  conflict,
  theirs: theirsTitle,
}: NoteFieldProps & { text: string }) {
  const { t } = useLingui();
  const format = useFormatters();
  const { status, failures, isBack, theirs, arrivals } = state;
  const [focusToken, setFocusToken] = useState(0);
  const [isTrying, setIsTrying] = useState(false);

  // “Try again” goes once it is saved, and with it the keyboard, which goes on in the note then.
  const isAtRetry = useRef(false);
  useEffect(() => {
    if (status === 'failed' || !isAtRetry.current) return;
    isAtRetry.current = false;
    setFocusToken((token) => token + 1);
  }, [status]);
  const tryAgain = async () => {
    setIsTrying(true);
    await note.flush().catch(() => undefined);
    setIsTrying(false);
  };

  const box = useRef<HTMLDivElement>(null);
  const seen = useRef(arrivals);
  useEffect(() => {
    const el = box.current;
    if (!el || seen.current === arrivals) return;
    seen.current = arrivals;
    el.removeAttribute('data-arrived');
    // Measured, so that it begins anew when it is still going on.
    el.getBoundingClientRect();
    el.setAttribute('data-arrived', '');
  }, [arrivals]);

  const offered = lines.filter((line) => !noteHasLine(text, line));
  const limit = format.number(readChars);
  const max = format.number(maxChars);

  return (
    <div>
      <div
        ref={box}
        className="fairuz-field is-line note-field"
        // Around the text, and below a short one, a press is one in the note.
        onMouseDown={(event) => {
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          setFocusToken((token) => token + 1);
        }}
      >
        <RichField
          variant="prose"
          value={text}
          onChange={(next) => note.write(next)}
          focusToken={focusToken}
          minRows={minRows}
          maxHeightClass="max-h-none"
          slashMenu={false}
          ariaLabel={label}
          ariaDescribedBy={describedBy}
          placeholder={placeholder}
        />
      </div>

      {/* Everything here saves itself, so there are only words where that did not work. */}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-600">
        <span role="status" className="text-red-700">
          {status === 'failed' ? (
            // Anew each time, so that a screen reader says it again.
            <span key={failures}>
              <Trans>Your last changes aren’t saved.</Trans>
            </span>
          ) : status === 'too_long' ? (
            <Trans comment="max is a number, e.g. 20,000">
              This note is too long to save. The most it can hold is {max} characters.
            </Trans>
          ) : status === 'conflict' ? (
            conflict
          ) : isBack ? (
            // Whoever sees the words go knows by that.
            <span className="sr-only">
              <Trans comment="A note that could not be saved before is saved now">Saved</Trans>
            </span>
          ) : null}
        </span>
        {status === 'failed' ? (
          <Button
            busy={isTrying}
            onFocus={() => (isAtRetry.current = true)}
            onBlur={() => (isAtRetry.current = false)}
            onClick={() => void tryAgain()}
          >
            <Trans>Try again</Trans>
          </Button>
        ) : null}
        {text.trim().length > readChars && status !== 'too_long' ? (
          <span className="text-amber-800">
            <Trans comment="limit is a number, e.g. 2,000">
              This is a long note: only the first {limit} characters are read.
            </Trans>
          </span>
        ) : null}
      </div>

      {offered.length > 0 ? (
        <ul
          aria-label={t({
            message: 'Lines you can add',
            comment: 'Name of a list of ready-made sentences the learner can add to their note',
          })}
          className="set-lines"
        >
          {offered.map((line) => (
            <li key={line}>
              <button
                type="button"
                className="ov-row"
                onClick={() => {
                  note.write(appendNoteLine(text, line));
                  setFocusToken((token) => token + 1);
                }}
              >
                <PlusIcon size={13} />
                <span className="min-w-0 flex-1">{line}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {theirs ? (
        <div className="mt-1">
          <OtherVersion
            title={theirsTitle}
            text={theirs.content}
            onKeepMine={() => void note.keepMine().catch(() => undefined)}
            onTake={() => note.takeTheirs()}
          />
        </div>
      ) : null}
    </div>
  );
}
