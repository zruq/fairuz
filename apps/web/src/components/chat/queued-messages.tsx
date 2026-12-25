import { Trans, useLingui } from '@lingui/react/macro';
import { replaceAttachments } from '@fairuz/contracts';
import { Fragment } from 'react';
import { stripMarkdownForPreview } from '../../lib/note-text.ts';
import type { QueuedMessage } from '../../state/workbench-store.ts';
import { ArrowUpIcon, CloseIcon, PenIcon } from '../ui/icons.tsx';
import { Button } from '../ui/button.tsx';
import { ResultLine } from './result-line.tsx';

// From the private use area, so no message holds it.
const PLACE = '\uE000';

/** The words of a message, run together. Their direction comes from the words, not from what is attached. */
function Words({ content }: { content: string }) {
  const labels: string[] = [];
  const words = replaceAttachments(content, (_ref, label) => {
    labels.push(stripMarkdownForPreview(label));
    return PLACE;
  });
  return (stripMarkdownForPreview(words) || words).split(PLACE).map((part, i) => (
    <Fragment key={i}>
      {i > 0 ? <bdi>{labels[i - 1]}</bdi> : null}
      {part}
    </Fragment>
  ));
}

/**
 * Messages written while the tutor was replying, above the composer. Each looks as it will in the
 * chat, in outline until it is sent. They go out one by one after each reply; after a Stop or an
 * error they wait. The next one can be sent now (stopping the reply); any can be taken back into the
 * composer to edit, or removed.
 */
export function QueuedMessages({
  messages,
  paused,
  onSendNow,
  onEdit,
  onRemove,
}: {
  messages: readonly QueuedMessage[];
  paused: boolean;
  onSendNow: (id: string) => void;
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const { t } = useLingui();
  const editAndRemove = ({ id, content }: QueuedMessage) => (
    <>
      {/* A result has no words of theirs to change. */}
      {content ? (
        <Button
          variant="ghost"
          icon={<PenIcon size={14} />}
          onClick={() => onEdit(id)}
          aria-label={t`Edit in the composer`}
          title={t`Edit in the composer`}
        />
      ) : null}
      <Button
        variant="ghost"
        icon={<CloseIcon size={14} />}
        onClick={() => onRemove(id)}
        aria-label={t`Remove`}
        title={t`Remove`}
      />
    </>
  );
  return (
    <section aria-label={t`Waiting to send`} className="chat-queue">
      {messages.map((message, index) => {
        const isNext = index === 0;
        return (
          <div key={message.id} className="group">
            <div className="chat-queue-row">
              {message.content ? (
                <div className="chat-asked is-said is-waiting">
                  <p className="line-clamp-2 wrap-anywhere" dir="auto">
                    <Words content={message.content} />
                  </p>
                </div>
              ) : (
                <ResultLine
                  isWaiting
                  sent={{
                    quizRef: message.quiz?.ref ?? null,
                    workRef: message.workRef ?? null,
                    reports: [...message.reports],
                  }}
                />
              )}
              {/* On the left of a message, and after a line, which begins in the margin. */}
              {isNext ? null : (
                <span
                  className={`${message.content ? 'order-first' : 'rtl:order-first'} flex shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100`}
                >
                  {editAndRemove(message)}
                </span>
              )}
            </div>
            {isNext ? (
              <div className="chat-queue-row mt-0.5">
                <span className="chat-queue-when min-w-0 truncate px-1 text-xs text-stone-500">
                  {/* One from before a restart waits, also after this reply. */}
                  {paused || message.held ? (
                    <Trans comment="A message that is not sent until the learner says so">
                      Waiting
                    </Trans>
                  ) : (
                    <Trans comment="Under a message written while the tutor replies">
                      Sends after this reply
                    </Trans>
                  )}
                </span>
                <span className="flex shrink-0">{editAndRemove(message)}</span>
                <Button
                  variant={paused ? 'primary' : 'secondary'}
                  icon={<ArrowUpIcon size={14} />}
                  onClick={() => onSendNow(message.id)}
                  title={paused ? undefined : t`Stop reply and send now`}
                >
                  <Trans>Send now</Trans>
                </Button>
              </div>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
