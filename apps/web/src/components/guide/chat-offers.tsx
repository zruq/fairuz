import { Trans, useLingui } from '@lingui/react/macro';
import { isPartUnderWay, kindOfStep, type ThreadMessage } from '@fairuz/contracts';
import { Button } from '../ui/button.tsx';
import { CheckIcon } from '../ui/icons.tsx';
import { useWorkOfChat } from './use-work.ts';
import { useWayOnOfChat } from './use-way-on.ts';

/** Over the message box: something to ask for with one click. */
export function ChatOffers({
  threadId,
  isAsked,
  disabled,
  onSend,
}: {
  threadId: string | undefined;
  /** The tutor waits for an answer, with choices of its own. */
  isAsked: boolean;
  disabled: boolean;
  onSend: (message: string) => void;
}) {
  const { t } = useLingui();
  const step = useWayOnOfChat(threadId)?.step;
  if (!step || isAsked) return null;
  const kind = kindOfStep(step);
  if (kind === 'quiz') return null;
  const message =
    kind === 'read'
      ? t({ message: 'What should I look for?', comment: 'Message to the tutor, while reading' })
      : t({ message: 'I’m stuck', comment: 'Message to the tutor' });
  return (
    <div className="chat-offers">
      <Button disabled={disabled} onClick={() => onSend(message)}>
        {message}
      </Button>
    </div>
  );
}

/** At the end of the chat of something that is done, unless the chat has just said so. */
export function TickedOff({
  threadId,
  messages,
}: {
  threadId: string | undefined;
  messages: readonly Pick<ThreadMessage, 'role' | 'workRef'>[];
}) {
  const work = useWorkOfChat(threadId);
  if (messages.findLast(({ role }) => role === 'user')?.workRef) return null;
  if (!work?.part.isDone || isPartUnderWay(work.part, work.place)) return null;
  return (
    <p className="work-in flex items-center gap-1.5 ps-5.5 text-xs text-stone-500">
      <CheckIcon size={12} />
      <Trans comment="At the end of a chat in which something was worked on, such as an exercise">
        Ticked off
      </Trans>
    </p>
  );
}
