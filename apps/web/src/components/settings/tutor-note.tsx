import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { PROFILE_MAX_CHARS, PROFILE_PROMPT_MAX_CHARS } from '@fairuz/contracts';
import { learnerNote, useLearnerNote } from '../../state/use-learner-note.ts';
import { NoteField } from '../note-field.tsx';

/**
 * Ready-made lines, offered beside the note. Each is a complete instruction to the tutor
 * that goes into the note word for word, so it must read well in the learner's own voice and suit
 * any subject, from law to biology.
 */
const SUGGESTED_LINES: MessageDescriptor[] = [
  msg({
    message: 'Start with the big picture, then go into detail.',
    comment: 'A line the learner can add to their note to the tutor; written to the tutor',
  }),
  msg({
    message: 'Let me try to answer before you explain.',
    comment: 'A line the learner can add to their note to the tutor; written to the tutor',
  }),
  msg({
    message: 'Keep answers short unless I ask for more.',
    comment: 'A line the learner can add to their note to the tutor; written to the tutor',
  }),
  msg({
    message: 'Give me a concrete example for every new idea.',
    comment: 'A line the learner can add to their note to the tutor; written to the tutor',
  }),
  msg({
    message: 'Keep key terms in the language of my course.',
    comment: 'A line the learner can add to their note to the tutor; written to the tutor',
  }),
  msg({
    message: 'Don’t search the web unless I ask.',
    comment: 'A line the learner can add to their note to the tutor; written to the tutor',
  }),
];

/** What the learner tells every tutor about themselves (`profile.md`). */
export function TutorNote() {
  const { t } = useLingui();
  const state = useLearnerNote();
  return (
    <NoteField
      note={learnerNote}
      state={state}
      maxChars={PROFILE_MAX_CHARS}
      readChars={PROFILE_PROMPT_MAX_CHARS}
      label={t`Note to Fairuz`}
      placeholder={t`What are you learning, and what for? What do you already know well, and what trips you up?`}
      lines={SUGGESTED_LINES.map((line) => t(line))}
      conflict={
        <Trans>This note was also changed outside Fairuz. Which one do you want to keep?</Trans>
      }
      theirs={
        <Trans comment="Above the text of the note as it was changed in another app">
          The version from outside Fairuz
        </Trans>
      }
    />
  );
}
