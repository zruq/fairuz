import { msg, ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { RememberKnownProps } from 'fairuz/next';
import {
  appendNoteLine,
  noteHasLine,
  PROFILE_PROMPT_MAX_CHARS,
  serverMessage,
  withoutNoteLine,
} from '@fairuz/contracts';
import { type ReactNode, useRef, useState } from 'react';
import { isSecondPress, notePress } from '../../components/guide/second-press.ts';
import { Button } from '../../components/ui/button.tsx';
import { CheckIcon, NuqtaIcon } from '../../components/ui/icons.tsx';
import { useFormatters } from '../../i18n/format.ts';
import { i18n } from '../../i18n/i18n.ts';
import { describeServerMessage } from '../../lib/server-messages.ts';
import { learnerNote } from '../../state/use-learner-note.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { thatFit } from './known-line.ts';
import { tellPlugin } from './saving.ts';

/** Without a `line` it was in the note before, and is not taken back here. */
interface Remembered {
  line: string | null;
  names: readonly string[];
}
/** By item, what they had remembered, for as long as the window is open. */
const written = new Map<string, readonly Remembered[]>();

/** Changes the note about themselves, or throws and leaves it as it was. */
async function changeNote(change: (note: string) => string): Promise<void> {
  await learnerNote.refresh();
  const { text } = learnerNote.store.getState();
  if (text === null) throw new Error(i18n._(msg`Your note could not be changed.`));
  const next = change(text);
  if (next.trim().length > PROFILE_PROMPT_MAX_CHARS && next.length > text.length) {
    throw new Error(
      describeServerMessage(
        serverMessage('tutor_note_full', { note: 'everywhere' }, 'No room left in the note'),
      ),
    );
  }
  learnerNote.write(next);
  await learnerNote.flush();
}

/**
 * Offers to remember in every project what they said they know, so that the next book does not ask
 * again. Once for each, and only a click writes it.
 */
export function RememberKnown({ itemId, known, onAnswer, className = '' }: RememberKnownProps) {
  const { t } = useLingui();
  const format = useFormatters();
  const [done, setDone] = useState(() => written.get(itemId) ?? []);
  const [isBusy, setIsBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const lineWith = (subjects: string) =>
    t({
      message: `I have already learned: ${ph({ subjects })}.`,
      comment: 'A line in the learner’s note about themselves; {subjects} is a list',
    });
  // The names are the tutor's: nothing is written that is not seen as it stands.
  const offered = thatFit(known, (names) => lineWith(format.list(names)));
  const subjects = format.list(offered.names);
  const line = lineWith(subjects);
  const isOffer = offered.ids.length > 0;

  /** The buttons go with what they did, so the keyboard stays with what is there instead. */
  function settle(next: typeof done) {
    // Another button can stand under the pointer now, for words that they have not read.
    notePress();
    written.set(itemId, next);
    setDone(next);
    box.current?.focus({ preventScroll: true });
  }
  /** Whether it was done. */
  async function attempt(work: () => Promise<void>): Promise<boolean> {
    if (isSecondPress()) return false;
    setIsBusy(true);
    try {
      await work();
      return true;
    } catch (error) {
      const why = error instanceof Error ? error.message : t`Your note could not be changed.`;
      workbenchStore.getState().setGlobalError(why);
      return false;
    } finally {
      setIsBusy(false);
    }
  }
  async function remember() {
    const isDone = await attempt(async () => {
      let isNew = false;
      await changeNote((note) => {
        isNew = !noteHasLine(note, line);
        return isNew ? appendNoteLine(note, line) : note;
      });
      settle([...done, { line: isNew ? line : null, names: offered.names }]);
    });
    // Not to be offered again, and what was left out of it is next.
    if (isDone) tellPlugin(() => onAnswer(offered.ids));
  }
  const lines = done.flatMap((one) => one.line ?? []);
  const undo = () =>
    attempt(async () => {
      await changeNote((note) =>
        lines.reduce((rest, own) => withoutNoteLine(rest, own) ?? rest, note),
      );
      settle(done.filter((one) => one.line === null));
    });

  // It stays when nothing is left in it: the keyboard goes on from there.
  const isEmpty = !isOffer && done.length === 0;
  return (
    <div
      ref={box}
      tabIndex={-1}
      className={`text-sm text-stone-700 outline-none ${isEmpty ? '' : `flex flex-col gap-2 ${className}`}`}
    >
      {done.length > 0 ? (
        <Row icon={<CheckIcon size={13} className="text-correct-words" />}>
          <p role="status" className="text-stone-600">
            {t({
              message: `Remembered in every project: ${ph({ subjects: format.list([...new Set(done.flatMap(({ names }) => names))]) })}`,
              comment: '{subjects} is a list of what the learner knows',
            })}
          </p>
          {lines.length > 0 ? (
            <Button variant="ghost" disabled={isBusy} onClick={() => void undo()}>
              <Trans>Undo</Trans>
            </Button>
          ) : null}
        </Row>
      ) : null}
      {isOffer ? (
        <Row icon={<NuqtaIcon size={9} className="text-nuqta" />}>
          <p className="me-2">
            {t({
              message: `Shall I remember in every project that you know this: ${ph({ subjects })}?`,
              comment: 'The tutor asks; {subjects} is a list of what they said they know',
            })}
          </p>
          <span className="flex gap-1">
            <Button variant="secondary" disabled={isBusy} onClick={() => void remember()}>
              <Trans comment="Of what the tutor should keep in mind">Remember</Trans>
            </Button>
            <Button
              variant="ghost"
              disabled={isBusy}
              onClick={() => {
                if (isSecondPress()) return;
                settle(done);
                tellPlugin(() => onAnswer(offered.ids));
              }}
            >
              <Trans>No, thanks</Trans>
            </Button>
          </span>
        </Row>
      ) : null}
    </div>
  );
}

/** The buttons go under a line that is long, and the icon stays beside its first words. */
function Row({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-2">
      {/* The empty letter gives it the line of the words. */}
      <span className="flex w-3.5 shrink-0 items-center justify-center before:content-['\200b']">
        {icon}
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1.5">{children}</div>
    </div>
  );
}
