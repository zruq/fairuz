import { Trans, useLingui } from '@lingui/react/macro';
import type { Artifact, Mistake, MistakePayload } from '@fairuz/contracts';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { directionOfText } from '../../../lib/text-direction.ts';
import { serverMessageText } from '../../../lib/server-messages.ts';
import { useCheckMistakeWordsMutation } from '../../../state/chat-ai.ts';
import { useFocusResult } from '../quiz/use-focus-result.ts';
import { Button } from '../../ui/button.tsx';
import { ChatIcon } from '../../ui/icons.tsx';
import { Problem, Quote, Said, Words, WritingField } from './mistake-parts.tsx';
import { useDraft, useMistakeChat } from './use-mistake.ts';

/** Where the learner is with their own words, which says what of the page is covered. */
export interface WritingState {
  isWriting: boolean;
  /** Something is written that was not read yet. */
  hasUnread: boolean;
}

/** The idea in the learner's own words, which the tutor reads. What is left goes on in a chat. */
export function OwnWords({
  artifact,
  payload: { words, check, chatId },
  mistake,
  onKeep,
  onWriting,
  onHandedIn,
}: {
  artifact: Artifact;
  payload: MistakePayload;
  mistake: Mistake | null;
  onKeep: () => void;
  onWriting: (state: WritingState) => void;
  onHandedIn: () => void;
}) {
  const { t } = useLingui();
  const send = useCheckMistakeWordsMutation(artifact.projectId);
  const chat = useMistakeChat(artifact, chatId);
  const { resultRef, followResult } = useFocusResult();
  const { text, setText, hadDraft } = useDraft(artifact.id, artifact.projectId, words);
  const [isEditing, setEditing] = useState(hadDraft);
  const [isWriting, setWriting] = useState(false);
  /** The words that were just handed in here, and not on a page that was opened later. */
  const [awaited, setAwaited] = useState<string | null>(null);

  const sectionRef = useRef<HTMLElement>(null);
  /** They went on to something else while it was read, which can take a while. */
  const hasMovedOn = useRef(false);

  const isBusy = send.isPending || check?.status === 'pending';
  useEffect(() => {
    if (!isBusy) return;
    const onUse = ({ target }: Event) => {
      if (!(target instanceof Element) || sectionRef.current?.contains(target)) return;
      // A press on the empty page, or to scroll it, means nothing.
      const isOnPage = sectionRef.current?.closest('.item-stage')?.contains(target);
      if (!isOnPage || target.closest('button, a, textarea')) hasMovedOn.current = true;
    };
    const events = ['pointerdown', 'focusin'] as const;
    for (const event of events) document.addEventListener(event, onUse, true);
    return () => {
      for (const event of events) document.removeEventListener(event, onUse, true);
    };
  }, [isBusy]);
  const isKept = check?.status === 'done' && check.isUnderstood && !isEditing && !isBusy;
  const problem =
    send.error ??
    (check?.status === 'failed' && check.error ? new Error(serverMessageText(check.error)) : null);

  const hasUnread = text.trim() !== words;
  const tellWriting = useEffectEvent(onWriting);
  useEffect(() => tellWriting({ isWriting, hasUnread }), [isWriting, hasUnread]);

  // What is left to talk about is a question of the tutor's, so its chat comes up by itself.
  const isAnswered = awaited !== null && awaited === check?.id && check.status !== 'pending';
  const goOn = useEffectEvent(() => {
    setAwaited(null);
    const isLeft = check?.status === 'done' && !check.isUnderstood;
    // What is done in the frame of an activity is not heard of here.
    const isInFrame = document.activeElement instanceof HTMLIFrameElement;
    if (isLeft && chatId && !hasMovedOn.current && !isInFrame) chat.show();
  });
  useEffect(() => {
    if (isAnswered) goOn();
  }, [isAnswered]);

  function handIn() {
    if (!mistake) return;
    onKeep();
    onHandedIn();
    hasMovedOn.current = false;
    setEditing(false);
    // The field can still have the keyboard, or be gone without letting go of it.
    setWriting(false);
    // As it is saved, or what is left of it would be a draft.
    setText(text.trim());
    followResult();
    send.mutate(
      { mistakeId: mistake.id, words: text.trim() },
      { onSuccess: ({ artifact }) => setAwaited(checkIdOf(artifact)) },
    );
  }

  return (
    <section ref={sectionRef} className="mistake-row">
      <h2>
        <Trans comment="Heading over a field in which the learner explains an idea">
          In your own words
        </Trans>
      </h2>
      {isKept ? (
        // The field is gone, and with it the keyboard's place.
        <div ref={resultRef} tabIndex={-1} dir={directionOfText(words)} className="mistake-kept">
          <Quote>{words}</Quote>
          <Button variant="ghost" onClick={() => setEditing(true)}>
            <Trans>Edit</Trans>
          </Button>
        </div>
      ) : (
        <WritingField
          label={t`In your own words`}
          placeholder={t`As you would say it to someone who hasn’t read it`}
          value={text}
          onChange={(next) => {
            setText(next);
            setEditing(true);
            setWriting(true);
          }}
          isBusy={isBusy}
          canSend={mistake !== null}
          onFocus={() => setWriting(true)}
          onLeave={() => setWriting(false)}
          onSend={handIn}
        />
      )}
      {isBusy ? (
        <Said isWorking>
          <Trans>Reading what you wrote</Trans>
        </Said>
      ) : problem ? (
        <Problem error={problem} />
      ) : check?.status === 'done' && !(isEditing && check.isUnderstood) ? (
        <Said
          end={
            chat.isThere ? (
              <Button variant="ghost" icon={<ChatIcon size={16} />} onClick={chat.show}>
                <Trans>Open chat</Trans>
              </Button>
            ) : null
          }
        >
          <Words text={check.reply} />
        </Said>
      ) : null}
    </section>
  );
}

const checkIdOf = (artifact: Artifact) =>
  artifact.primitive === 'mistake' ? (artifact.payload.check?.id ?? null) : null;
