import { Trans, useLingui } from '@lingui/react/macro';
import {
  type RememberedIn,
  type RememberPlace,
  rememberSuggestion,
  type ThreadMessage,
  withoutEscapes,
} from '@fairuz/contracts';
import { useNavigate } from '@tanstack/react-router';
import { settingsAt } from '../../lib/workbench-search.ts';
import { useRememberMutation } from '../../state/use-workbench-data.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { Button } from '../ui/button.tsx';
import { CheckIcon, CloseIcon, NuqtaIcon } from '../ui/icons.tsx';

/**
 * A line the tutor offers to keep about how to help the learner, in the flow of a `TUTOR_REPLY`.
 * Only a click here writes it. It is on offer while the reply `isLast`: writing on is an
 * answer too.
 */
export function RememberOffer({ reply, isLast }: { reply: ThreadMessage; isLast: boolean }) {
  const { t } = useLingui();
  const { mutate, isPending } = useRememberMutation();
  const suggestion = rememberSuggestion(reply.steps);
  if (!suggestion || suggestion.answer === 'dismissed') return null;
  const { line, where, replaces, answer } = suggestion;
  const decide = (next: RememberedIn | null) =>
    mutate({ threadId: reply.threadId, messageId: reply.id, answer: next });

  if (answer) {
    return (
      <p role="status" className="flex items-center gap-2 text-xs text-stone-600">
        <CheckIcon size={13} className="shrink-0 text-correct-words" />
        <NoteLink place={answer} />
        {isLast ? (
          <button
            type="button"
            disabled={isPending}
            onClick={() => decide(null)}
            className="cursor-pointer rounded-xs font-medium text-indigo-700 hover:underline"
          >
            <Trans>Undo</Trans>
          </button>
        ) : null}
      </p>
    );
  }
  if (!isLast) return null;
  const isForProject = where === 'project';
  const places: [RememberPlace, string][] = replaces
    ? // Only one of the notes says it.
      [[where, isForProject ? t`Change it for this project` : t`Change it for every project`]]
    : isForProject
      ? [
          ['project', t`Remember in this project`],
          [
            'everywhere',
            t({
              message: 'In every project',
              comment: 'Where the tutor should remember something',
            }),
          ],
        ]
      : [
          ['everywhere', t`Remember in every project`],
          [
            'project',
            t({
              message: 'Only in this project',
              comment: 'Where the tutor should remember something',
            }),
          ],
        ];
  return (
    <div className="pt-1">
      <div className="flex gap-1.5">
        <NuqtaIcon size={9} className="mt-1.5 shrink-0 text-nuqta" />
        {/* In another script than the interface, it still starts beside its stone. */}
        <div className="min-w-0 flex-1 font-reading text-[0.9375rem] leading-snug wrap-break-word text-stone-900">
          {replaces ? (
            <p className="text-stone-500">
              <del>
                <bdi>{withoutEscapes(replaces)}</bdi>
              </del>
            </p>
          ) : null}
          <p>
            <bdi>{withoutEscapes(line)}</bdi>
          </p>
        </div>
        <Button
          variant="ghost"
          icon={<CloseIcon size={12} />}
          aria-label={t`No, thanks`}
          title={t`No, thanks`}
          disabled={isPending}
          onClick={() => decide('dismissed')}
          className="-my-1 shrink-0"
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-0.5 ps-[15px]">
        {places.map(([place, label]) => (
          <Button
            key={place}
            variant={place === where ? 'secondary' : 'ghost'}
            disabled={isPending}
            onClick={() => decide(place)}
          >
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** Says where a line went, and opens the note it is in now. */
function NoteLink({ place }: { place: RememberPlace }) {
  const navigate = useNavigate();
  const { openPage } = useTabActions();
  return (
    <button
      type="button"
      onClick={() =>
        place === 'project'
          ? openPage('about')
          : void navigate({ ...settingsAt('about-you'), search: (prev) => prev })
      }
      className="cursor-pointer rounded-xs underline decoration-stone-300 decoration-dotted underline-offset-2 hover:text-stone-950 hover:decoration-stone-500"
    >
      {place === 'project' ? (
        <Trans>Remembered in this project</Trans>
      ) : (
        <Trans>Remembered in every project</Trans>
      )}
    </button>
  );
}
