import { useLingui } from '@lingui/react/macro';
import type { AssessmentItem } from '@fairuz/contracts';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLayoutPreferences } from '../../../state/layout-preferences.ts';
import { useCoversRest, useDesk } from '../../frame/desk-place.tsx';
import { Button } from '../../ui/button.tsx';
import { SidePanelIcon } from '../../ui/icons.tsx';
import type { AnswerDeskState } from './use-answer-desk.ts';
import { QUESTION_COLUMN, QuestionWords } from './worksheet.tsx';
import './answer-desk.css';

/**
 * An answer with the whole window for it, and the question beside it: a page to write on, in which a
 * sketch opens where it stands. All of it is saved all the while, so there is only one way out, and
 * nothing to lose on it.
 */
export function AnswerDesk(props: AnswerDeskProps) {
  const place = useDesk((s) => s.place);
  return place && createPortal(<Desk {...props} />, place);
}

interface AnswerDeskProps {
  item: AssessmentItem;
  number: number;
  desk: AnswerDeskState;
  onJumpToPage?: (pageNum: number, resourceId?: string) => void;
  /** The time that is left, in a timed quiz. */
  clock?: ReactNode;
  /** The field that they write in. */
  field: ReactNode;
  /** How sure they are, or that they don’t know. */
  confidence: ReactNode;
  /** What can be done with the question, each a button with words. */
  tools: ReactNode;
  /** Has it graded, where that can be done now. */
  grade: ReactNode;
  /** The rest of the card: hints, and what came of the grading. */
  children: ReactNode;
}

function Desk({
  item,
  number,
  desk,
  onJumpToPage,
  clock,
  field,
  confidence,
  tools,
  grade,
  children,
}: AnswerDeskProps) {
  const { t } = useLingui();
  const hasPanel = useDesk((s) => s.hasPanel);
  const { deskChat, setDeskChat } = useLayoutPreferences();
  useCoversRest();

  return (
    <section aria-label={t`Answer to question ${number}`} className="answer-desk">
      <div className="answer-side">
        <div className="answer-side-top">
          <QuestionWords
            item={item}
            number={number}
            onJumpToPage={onJumpToPage}
            className="desk-question"
          />
          <div className={`answer-tools ${QUESTION_COLUMN}`}>
            {confidence}
            {tools}
            {hasPanel ? (
              <Button
                variant="ghost"
                icon={<SidePanelIcon size={16} />}
                onClick={() => setDeskChat(!deskChat)}
                aria-expanded={deskChat}
              >
                {deskChat ? t`Hide the chat` : t`Show the chat`}
              </Button>
            ) : null}
          </div>
          {children}
        </div>
        {desk.hasFailed ? (
          <p role="alert" className="px-5 pb-3 text-sm text-danger-words">
            {t`The sketch could not be saved.`}
          </p>
        ) : null}
        <div className="answer-foot">
          <Button
            variant="primary"
            busy={desk.isLeaving}
            disabled={desk.isLeaving}
            onClick={() => void desk.done()}
          >
            {t({ message: 'Done', context: 'finish editing' })}
          </Button>
          {grade}
          {clock ? <span className="ms-auto flex">{clock}</span> : null}
        </div>
      </div>
      <div className="answer-main">
        <div className="answer-page">
          <div className="answer-sheet">{field}</div>
        </div>
      </div>
    </section>
  );
}
