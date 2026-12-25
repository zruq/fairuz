import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { isPartUnderWay, kindOfStep, type ThreadMessage } from '@fairuz/contracts';
import { isolate } from '../../lib/isolate.ts';
import { useLayoutPreferences } from '../../state/layout-preferences.ts';
import { Button } from '../ui/button.tsx';
import { CheckIcon } from '../ui/icons.tsx';
import { useWorkOfChat } from './use-work.ts';
import { useWayOn } from './use-way-on.ts';

/**
 * Over the message box: something to ask for with one click, and the way on with what this
 * chat works on while the guide above the page is hidden.
 */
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
  const current = useWayOn();
  const isGuideShown = useLayoutPreferences((s) => s.planGuide);
  const work = current?.threadId === threadId ? current : null;

  const kind = work?.step && kindOfStep(work.step);
  const help = work?.step
    ? kind === 'quiz'
      ? null
      : kind === 'read'
        ? t({ message: 'What should I look for?', comment: 'Message to the tutor, while reading' })
        : t({ message: 'I’m stuck', comment: 'Message to the tutor' })
    : null;
  const message = isAsked ? null : help;
  const buttons = work && !isGuideShown ? [work.search, work.go].filter((b) => b !== null) : [];
  if (!message && buttons.length === 0) return null;
  const { way } = work ?? {};
  return (
    <div className="mx-auto flex w-full max-w-[39.5rem] flex-wrap items-center gap-1.5 px-3 pt-2 pb-1">
      {message ? (
        <Button disabled={disabled} onClick={() => onSend(message)}>
          {message}
        </Button>
      ) : null}
      <span className="ms-auto flex min-w-0 gap-1.5">
        {buttons.map((button) => (
          <Button
            key={button.label}
            disabled={button.disabled}
            focusableWhenDisabled
            onClick={button.run}
            className="min-w-0"
          >
            <span className="truncate">
              {way?.kind === 'start' && button === work?.go
                ? t({
                    message: `Start: ${ph({ title: isolate(way.next.title) })}`,
                    comment: 'Starts a study plan item',
                  })
                : button.label}
            </span>
          </Button>
        ))}
      </span>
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
