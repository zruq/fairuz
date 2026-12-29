import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { kindOfStep, type WorkStep, type WorkStepKind } from '@fairuz/contracts';
import { useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { WORK_STEP_KIND_LABELS } from '../../lib/labels.ts';
import { itemKind } from '../../plugins/plugins.ts';
import { useDrawing } from '../../plugins/use-plugins.ts';
import { useOpenItemsData } from '../../state/plugin-items.ts';
import { RichMarkdown } from '../rich-markdown.tsx';
import {
  BookIcon,
  ChatIcon,
  NoteIcon,
  PenIcon,
  QuizIcon,
  SearchIcon,
  ExpandIcon,
} from '../ui/icons.tsx';
import { usePages } from '../../lib/pages-text.ts';
import { directionOfText } from '../../lib/text-direction.ts';
import './step-parts.css';

const STEP_ICONS: Record<WorkStepKind, ReactNode> = {
  read: <BookIcon size={12} />,
  note: <NoteIcon size={12} />,
  drawing: <PenIcon size={12} />,
  item: null,
  talk: <ChatIcon size={12} />,
  quiz: <QuizIcon size={12} />,
  search: <SearchIcon size={12} />,
  away: null,
};

const PART = 'flex items-baseline gap-1 whitespace-nowrap [&>svg]:shrink-0 [&>svg]:self-center';

/** What a step says to do. Only one with notation in it needs more than a line of text. */
export function StepText({ children }: { children: string }) {
  // As the line around it, which would show its end first if the two did not agree.
  const dir = directionOfText(children) ?? 'auto';
  return /[$`*]|\\\(/.test(children) ? (
    <div dir={dir}>
      <RichMarkdown content={children} className="fairuz-prose-inherit" />
    </div>
  ) : (
    <bdi dir={dir}>{children}</bdi>
  );
}

/** What a step is done with. */
function useStepKindName(): (kind: WorkStepKind) => string {
  const { t } = useLingui();
  const drawing = useDrawing();
  return (kind) => t(kind === 'drawing' && drawing ? drawing.is.name : WORK_STEP_KIND_LABELS[kind]);
}

function useKindOfItem(itemId: string) {
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const { items } = useOpenItemsData(projectId);
  const item = items.find(({ id }) => id === itemId);
  return item && itemKind(item);
}

/** The icon of an item that a step is done in. */
export function ItemSign({ itemId }: { itemId: string }) {
  const kind = useKindOfItem(itemId);
  return kind ? <kind.icon size={16} /> : <ExpandIcon size={16} />;
}

/** What an item of a plugin is, where a step is done in one. */
function KindOfItem({ itemId }: { itemId: string }) {
  const { t } = useLingui();
  const kind = useKindOfItem(itemId);
  if (!kind) return null;
  return (
    <span className={PART}>
      <kind.icon size={12} />
      {t(kind.name)}
    </span>
  );
}

/** What a step opens: what it is done in, and the pages. */
export function Opens({ step }: { step: WorkStep }) {
  const kindName = useStepKindName();
  const pagesText = usePages();
  const { pages } = step;
  const kind = kindOfStep(step);
  return (
    <span className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5 text-xs font-normal text-stone-500 empty:hidden">
      {step.doneIn && 'itemId' in step.doneIn ? (
        <KindOfItem itemId={step.doneIn.itemId} />
      ) : kind === null || kind === 'read' ? null : (
        <span className={PART}>
          {STEP_ICONS[kind]}
          {kindName(kind)}
        </span>
      )}
      {pages ? (
        <span className={`${PART} tabular-nums`}>
          {kind === 'read' ? STEP_ICONS.read : null}
          {pagesText(pages)}
        </span>
      ) : null}
    </span>
  );
}

const placeOf = (index: number, at: number) =>
  index < at ? 'behind' : index === at ? 'here' : 'ahead';

/** `at` is the step they are at: past the last one when all is done, -1 before the first. */
export function StepDot({ index, at }: { index: number; at: number }) {
  return <span aria-hidden className="step-nuqta" data-at={placeOf(index, at)} />;
}

/** All steps in a row. It has room for the dots to lean in, since a button cuts off what sticks out. */
export function StepDots({ count, at }: { count: number; at: number }) {
  return (
    <span className="flex h-5 shrink-0 items-center gap-1.5 px-1">
      {Array.from({ length: count }, (_, i) => (
        // Steps have no ids; their place is what they are.
        // oxlint-disable-next-line react/no-array-index-key
        <StepDot key={i} index={i} at={at} />
      ))}
    </span>
  );
}

/** On the button that begins something. */
export function StartLabel({ isGoing }: { isGoing: boolean }) {
  return isGoing ? (
    <Trans comment="Goes on with something to do">Continue</Trans>
  ) : (
    <Trans context="study plan item">Start</Trans>
  );
}

/** The name of that button where the title is not beside it. */
export function useStartName(): (of: { title: string; isGoing: boolean }) => string {
  const { t } = useLingui();
  return ({ title, isGoing }) =>
    isGoing
      ? t({
          message: `Continue: ${ph({ title })}`,
          comment: 'Goes on with something to do',
        })
      : t({ message: `Start: ${ph({ title })}`, comment: 'Starts something to do' });
}
