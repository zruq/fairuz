import { Trans, useLingui } from '@lingui/react/macro';
import { type Artifact, dayOf, type Mistake, type MistakeRecallPoint } from '@fairuz/contracts';
import { useEffect, useState } from 'react';
import { directionOfText } from '../../../lib/text-direction.ts';
import { useReaderFocus } from '../../../state/reader-focus.ts';
import { useRecallMistakeMutation } from '../../../state/use-workbench-data.ts';
import { useToday } from '../../../lib/day-format.ts';
import { Button } from '../../ui/button.tsx';
import { BookIcon } from '../../ui/icons.tsx';
import { TickGlyph } from '../quiz/ink.tsx';
import { useFocusResult } from '../quiz/use-focus-result.ts';
import { Problem, Quote, Said, Words, WritingField } from './mistake-parts.tsx';
import { useCoverablePlace, useDraft, usePagesBeside, usePlaceText } from './use-mistake.ts';

/** Something to know by heart: written from memory, then compared with the book. */
export function ToKnowByHeart({
  artifact,
  point: { id: pointId, right, tries, recall, clearedAt },
  mistake,
  onKeep,
}: {
  artifact: Artifact;
  point: MistakeRecallPoint;
  mistake: Mistake | null;
  onKeep: () => void;
}) {
  const { t } = useLingui();
  /** A page can hold several. */
  const key = `${artifact.id}/${pointId}`;
  const placeText = usePlaceText(artifact.projectId);
  const { openPlace } = usePagesBeside(artifact);
  const place = useCoverablePlace(artifact.projectId, recall);
  const send = useRecallMistakeMutation();
  const { resultRef, followResult } = useFocusResult();
  const { text, setText } = useDraft(key, artifact.projectId, '');
  const today = useToday();
  /** Once more, on a day it was tried already. */
  const [isAgain, setAgain] = useState(false);
  const last = tries.at(-1);
  // On another day it is asked anew, also when the page was open all night. `today` can be a minute
  // behind a try from just after midnight. Plugins go by the same in `isOnItsPage`
  // (`plugins/api/record.ts`), or they show what is asked here.
  const shown = last && dayOf(new Date(last.at)) >= today && !isAgain ? last : null;
  const isAsked = shown === null;

  // The words are covered in the book for as long as they are asked for here, and not only once it is
  // known where they stand: the page can be on screen already.
  const { resourceId, pageNum, words } = recall.place ?? {};
  useEffect(() => {
    if (!isAsked || !resourceId || !pageNum || !words) return;
    const { cover, uncover } = useReaderFocus.getState();
    cover(key, { resourceId, page: pageNum, words });
    return () => uncover(key);
  }, [key, isAsked, resourceId, pageNum, words]);

  function handIn() {
    if (!mistake) return;
    onKeep();
    followResult();
    send.mutate(
      { mistakeId: mistake.id, pointId, answer: text.trim() },
      {
        onSuccess: () => {
          setAgain(false);
          setText('');
          if (place) openPlace(place, true);
        },
      },
    );
  }

  return (
    <section className="mistake-row">
      <div dir={directionOfText(recall.ask)} className="mistake-ask">
        <Words text={recall.ask} />
        {clearedAt ? (
          <i>
            <bdi>
              <Trans comment="Beside something the learner had wrong and has said right since">
                Cleared up
              </Trans>
            </bdi>
          </i>
        ) : null}
      </div>
      {shown ? (
        <div ref={resultRef} tabIndex={-1}>
          {shown.isRight ? null : (
            <Quote isWrong label={t`You wrote`}>
              {shown.answer}
            </Quote>
          )}
          <div dir={directionOfText(recall.answer)} className="mistake-answer">
            <Quote
              label={
                shown.isRight ? t({ message: 'Correct', context: 'quiz outcome' }) : t`The answer`
              }
            >
              {shown.isRight ? shown.answer : recall.answer}
            </Quote>
            {shown.isRight ? <TickGlyph className="h-3 w-3.5 text-correct-words" /> : null}
          </div>
          <Said>
            <Words text={right} />
          </Said>
          {mistake?.resolved && shown.isOver ? (
            <p className="mistake-aside" role="status">
              <Trans comment="The learner remembered something on a later day, so the mistake leaves the list">
                You still knew it on another day, so this one is put away.
              </Trans>
            </p>
          ) : null}
        </div>
      ) : (
        <WritingField
          label={t`Your answer`}
          value={text}
          onChange={setText}
          isBusy={send.isPending}
          canSend={mistake !== null}
          isOneLine
          onSend={handIn}
        />
      )}
      {send.error ? <Problem error={send.error} /> : null}
      <div className="mistake-foot">
        {shown ? (
          <Button onClick={() => setAgain(true)}>
            <Trans>Try again</Trans>
          </Button>
        ) : null}
        {place ? (
          <Button
            variant="ghost"
            icon={<BookIcon size={13} />}
            title={isAsked ? t`Opens the page with the answer covered` : undefined}
            onClick={() => openPlace(place)}
          >
            <bdi>{placeText(place)}</bdi>
          </Button>
        ) : null}
      </div>
    </section>
  );
}
