import { type ReactNode, type Ref, useRef } from 'react';
import { RichMarkdown } from '../../rich-markdown.tsx';

export function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

/**
 * The cards of one quiz (`QuestionShell`), found in its own list: another can be open beside it, with
 * questions of the same ids.
 */
export function useQuestionCards() {
  const cardsRef = useRef<HTMLOListElement>(null);
  const cardOf = (itemId: string) => {
    const cards = cardsRef.current?.querySelectorAll<HTMLElement>('[data-question]') ?? [];
    return [...cards].find((card) => card.dataset.question === itemId) ?? null;
  };
  const scrollToQuestion = (itemId: string) =>
    cardOf(itemId)?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
  return { cardsRef, cardOf, scrollToQuestion };
}

/** What the tutor says before the questions, on the cover of a quiz. */
export function QuizWords({
  instructions,
  onJumpToPage,
  children,
}: {
  instructions?: string;
  onJumpToPage?: (pageNum: number, resourceId?: string) => void;
  children?: ReactNode;
}) {
  return (
    <>
      {instructions ? (
        <div>
          <RichMarkdown
            content={instructions}
            onJumpToPage={onJumpToPage}
            className="fairuz-prose-inherit"
          />
        </div>
      ) : null}
      {children}
    </>
  );
}

export interface SummaryCardProps {
  ref?: Ref<HTMLElement>;
  ariaLabelledBy?: string;
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
}

/** The card that is not a question: handing the answers in. */
export function SummaryCard({
  ref,
  ariaLabelledBy,
  ariaLabel,
  className = '',
  children,
}: SummaryCardProps) {
  return (
    <section
      ref={ref}
      aria-labelledby={ariaLabelledBy}
      aria-label={ariaLabel}
      className={`item-card mt-4 p-5 sm:p-6 ${className}`}
    >
      {children}
    </section>
  );
}
