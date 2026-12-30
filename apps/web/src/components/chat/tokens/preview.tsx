import { plural, ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  type Artifact,
  type AssessmentItem,
  choiceLetter,
  type Crop,
  isChoiceItem,
  mistakeMarkdown,
  partsOfAnswer,
  picksIn,
  type PluginItem,
  type Resource,
  rightChoices,
  takesSeveral,
} from '@fairuz/contracts';
import type { ReactNode } from 'react';
import { summarizeArtifact } from '../../../lib/artifact-summary.ts';
import { usePageNames } from '../../../lib/page-names.ts';
import { chatDisplayTitle } from '../../../lib/side-chat.ts';
import {
  useDrawingImageUrlBuilder,
  useNotePageDetailData,
  usePagePreviewUrlBuilder,
  useResourcesData,
} from '../../../state/use-workbench-data.ts';
import { ChoiceDisc } from '../../artifacts/quiz/choice-disc.tsx';
import { CrossGlyph, TickGlyph } from '../../artifacts/quiz/ink.tsx';
import { askedIn } from '../../artifacts/quiz/quiz-logic.ts';
import { QuizText } from '../../artifacts/quiz/quiz-text.tsx';
import { OUTCOME_LABELS } from '../../artifacts/quiz/worksheet.tsx';
import { useItemWords } from '../../../plugins/items/item-words.ts';
import { usePluginName } from '../../../plugins/use-plugins.ts';
import { RichMarkdown } from '../../rich-markdown.tsx';
import { CloseIcon, ImageIcon, TextIcon } from '../../ui/icons.tsx';
import type { ChatItem } from './chat-items.tsx';
import { Corners, PAPER, PictureLines, TextLines, usePictureText } from './cutting.tsx';
import { type QuizState, useQuizState } from './use-quiz-state.ts';
import { Button } from '../../ui/button.tsx';

type Of<K extends ChatItem['kind']> = Extract<ChatItem, { kind: K }>;
type ArtifactOf<P extends Artifact['primitive']> = Extract<Artifact, { primitive: P }>;

/** As much of a long text as a preview scrolls through. */
const TEXT_LIMIT = 4000;

/**
 * All of one item, drawn like the thing itself: enough to know it is the right one, and to check
 * what it says, without leaving the message.
 */
export function Preview({
  item,
  label,
  onOpen,
  onPicture,
  onRemove,
}: {
  item: ChatItem;
  /** What it is called in the message. */
  label: string;
  onOpen: () => void;
  /** Sends a passage with or without its picture; absent once it is sent. */
  onPicture?: (picture: boolean) => void;
  onRemove?: () => void;
}) {
  const { t } = useLingui();
  const open = useOpenLabel(item);
  const source = useSource(item);
  const picture = item.kind === 'image' || item.kind === 'plugin_item' ? item.url : null;
  return (
    <div className="fairuz-sheet overflow-hidden">
      {picture ? (
        // A picture is shown whole.
        <img
          src={picture}
          alt={item.kind === 'plugin_item' ? item.item.title : label}
          className={`${PAPER} block max-h-60 w-full object-contain`}
        />
      ) : (
        <div className="fairuz-preview-body max-h-60 overflow-y-auto p-3">
          <Body item={item} label={label} />
        </div>
      )}
      {open || source || onRemove ? (
        <div className="flex h-9 items-center gap-1 border-t border-stone-200 px-1.5">
          {open ? (
            <Button variant="ghost" onClick={onOpen}>
              {open}
            </Button>
          ) : null}
          {source ? (
            <span className="min-w-0 truncate text-2xs text-stone-500" dir="auto">
              {source}
            </span>
          ) : null}
          <span className="ms-auto flex shrink-0">
            {onPicture && item.kind === 'passage' ? (
              <PictureButton on={item.url !== null} onChange={onPicture} />
            ) : null}
            {onRemove ? (
              <Button
                variant="ghost"
                icon={<CloseIcon size={12} />}
                onClick={onRemove}
                aria-label={t({
                  message: `Remove ${ph({ attachment: label })}`,
                  comment:
                    'Removes an attachment from the message; {attachment} is its name, e.g. “Image” or “Your sketch”',
                })}
                title={t`Remove from this message`}
                className="size-6"
              />
            ) : null}
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** Switches a passage between its picture and its text alone. */
function PictureButton({ on, onChange }: { on: boolean; onChange: (picture: boolean) => void }) {
  const { t } = useLingui();
  const label = on ? t`Send without the picture` : t`Add a picture of it`;
  return (
    <Button
      variant="ghost"
      icon={on ? <TextIcon size={13} /> : <ImageIcon size={13} />}
      aria-label={label}
      title={label}
      onClick={() => onChange(!on)}
      className="size-6"
    />
  );
}

function useOpenLabel(item: ChatItem): string | null {
  const { t } = useLingui();
  switch (item.kind) {
    case 'passage':
    case 'area':
      return t({
        message: `Open page ${ph({ page: item.page })}`,
        context: 'preview of an attachment',
      });
    case 'image':
    case 'unknown':
      return null;
    case 'quiz':
      return t({ message: 'Open quiz', context: 'preview of an attachment' });
    case 'pdf':
      return t({ message: 'Open file', context: 'preview of an attachment' });
    case 'report':
      return item.item ? t({ message: 'Open', context: 'preview of an attachment' }) : null;
    case 'plugin_item':
      return t({ message: 'Open', context: 'preview of an attachment' });
    case 'note':
      return item.note.anchor
        ? t`Open comment`
        : t({ message: 'Open note', context: 'preview of an attachment' });
    case 'chat':
      return t({ message: 'Open chat', context: 'preview of an attachment' });
    case 'quote':
      if (item.note?.anchor) return t`Open comment`;
      if (item.note) return t({ message: 'Open note', context: 'preview of an attachment' });
      return item.isHere
        ? t({ message: 'Show in the chat', comment: 'Goes to the words that a message quotes' })
        : null;
    case 'artifact':
      switch (item.artifact.primitive) {
        case 'assessment':
          return t({ message: 'Open quiz', context: 'preview of an attachment' });
        case 'mistake':
          return t({ message: 'Work on it', comment: 'Opens the page of a mistake' });
      }
  }
}

/** Where it is from, when the preview itself does not say. */
function useSource(item: ChatItem): string | null {
  const pluginName = usePluginName();
  const crop = item.kind === 'passage' || item.kind === 'area' ? item.crop : null;
  const { resources } = useResourcesData(crop?.projectId);
  if (crop) {
    return resources.find((r) => r.id === crop.resourceId)?.title ?? null;
  }
  if (item.kind === 'quiz' && item.ref.itemId) return item.quiz.title;
  if (item.kind === 'plugin_item' && item.url) return item.item.title;
  if (item.kind === 'quote') return item.note?.title ?? null;
  if (item.kind === 'report') return item.item?.title ?? pluginName(item.report.pluginId);
  return null;
}

function Body({ item, label }: { item: ChatItem; label: string }) {
  switch (item.kind) {
    case 'passage':
      return <Passage item={item} />;
    case 'area':
      return item.url ? (
        <span className={`${PAPER} relative mx-auto block w-fit p-1.5`}>
          <img src={item.url} alt={label} className="max-h-48 w-auto" />
          <Corners />
        </span>
      ) : (
        <Title>{label}</Title>
      );
    case 'quiz':
      return <Quiz item={item} />;
    case 'pdf':
      return <Pdf pdf={item.pdf} />;
    case 'note':
      return <Note id={item.note.id} title={item.note.title} />;
    case 'plugin_item':
      return <ItemOfPlugin item={item.item} />;
    case 'report':
      return (
        <p className="text-sm whitespace-pre-wrap text-stone-800" dir="auto">
          {item.report.text}
        </p>
      );
    case 'chat':
      return <Title>{chatDisplayTitle(item.chat)}</Title>;
    case 'quote':
      return <RichMarkdown content={item.text} />;
    case 'image':
    case 'unknown':
      return (
        <>
          <Title>{label}</Title>
          {item.kind === 'unknown' ? (
            <p className="text-xs text-stone-500">
              <Trans>No longer available</Trans>
            </p>
          ) : null}
        </>
      );
    case 'artifact':
      switch (item.artifact.primitive) {
        case 'assessment':
          return <Results quiz={item.artifact} runId={null} />;
        case 'mistake': {
          // What is to be remembered is not given away in passing.
          const { payload } = item.artifact;
          const markdown = mistakeMarkdown(payload, () => '', { hidesAnswers: true });
          return <Start of={item.artifact} markdown={markdown} />;
        }
      }
  }
}

function Start({ of, markdown }: { of: { title: string }; markdown: string }) {
  return (
    <>
      <Title>{of.title}</Title>
      <RichMarkdown content={startOf(markdown)} />
    </>
  );
}

/** The start of a long text, cut between two paragraphs. */
function startOf(markdown: string): string {
  if (markdown.length <= TEXT_LIMIT) return markdown;
  const cut = markdown.lastIndexOf('\n\n', TEXT_LIMIT);
  return markdown.slice(0, cut > 0 ? cut : TEXT_LIMIT);
}

function Title({ children, end }: { children: string; end?: ReactNode }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-3 last:mb-0">
      <p className="min-w-0 text-sm font-semibold text-stone-900" dir="auto">
        {children}
      </p>
      {end ? <bdi className="shrink-0 text-xs text-stone-600">{end}</bdi> : null}
    </div>
  );
}

function Passage({ item: { crop, url } }: { item: Of<'passage' | 'area'> }) {
  const picture = usePictureText(crop, url);
  // Nothing until the picture is read, so the text does not flash before it.
  if (picture === null) return <div className="h-12" />;
  if (picture) return <PictureLines text={picture} alt={crop.extractedText} />;
  // Its words can't be cut out, but this is still what the tutor gets.
  return url ? (
    <span className={`${PAPER} mx-auto block w-fit p-1.5`}>
      <img src={url} alt={crop.extractedText} className="max-h-48 w-auto" />
    </span>
  ) : (
    <PassageLines crop={crop} />
  );
}

/** With its formulas and tables, for one from a text that has any. */
function PassageLines({ crop }: { crop: Crop }) {
  if (!crop.written) return <TextLines text={crop.extractedText} />;
  return (
    <div dir="auto" className="font-reading text-[0.8125rem] leading-6">
      <RichMarkdown content={crop.written} />
    </div>
  );
}

function Quiz({ item: { quiz, ref } }: { item: Of<'quiz'> }) {
  const state = useQuizState(quiz, ref.runId);
  const question = state.items.find((i) => i.id === ref.itemId);
  return question ? (
    <Question state={state} question={question} />
  ) : (
    <Results quiz={quiz} runId={ref.runId} />
  );
}

/** A question as it stands for the learner. Before it is checked, nothing hints at the answer. */
function Question({
  state: { questions, submitted },
  question,
}: {
  state: QuizState;
  question: AssessmentItem;
}) {
  const { t } = useLingui();
  const drawingUrl = useDrawingImageUrlBuilder();
  const state = questions?.get(question.id);
  const choice = isChoiceItem(question);
  const isSeveral = takesSeveral(question);
  const picks = picksIn(question, state?.response ?? '');
  const checked = submitted || state?.outcome != null;
  return (
    <div className="space-y-2 [--drawing-height:9rem] text-sm">
      <div dir="auto">
        <QuizText content={question.prompt} picturesStay />
      </div>
      {choice ? (
        <ul className="space-y-1.5">
          {question.choices.map((option, i) => {
            const picked = picks.includes(option);
            const mark =
              !checked || rightChoices(question).length === 0
                ? undefined
                : option.right
                  ? 'right'
                  : picked
                    ? 'wrong'
                    : undefined;
            return (
              <li key={option.id} className="flex items-start gap-2">
                <ChoiceDisc
                  letter={choiceLetter(i)}
                  picked={picked}
                  isBox={isSeveral}
                  mark={mark}
                />
                <div className="min-w-0 flex-1" dir="auto">
                  <QuizText content={option.text} picturesStay className="fairuz-prose-inherit" />
                  {mark ? (
                    <span className="sr-only">
                      {mark === 'right'
                        ? t({ message: 'Correct answer', context: 'quiz choice' })
                        : t({ message: 'Your answer, incorrect', context: 'quiz choice' })}
                    </span>
                  ) : null}
                  {mark === 'wrong' && option.why ? (
                    <div className="text-xs text-red-800">
                      <QuizText
                        content={option.why}
                        picturesStay
                        className="fairuz-prose-inherit"
                      />
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      {!choice && state?.response.trim() ? (
        <div dir="auto" className="rounded-lg px-2.5 py-2 ring-1 ring-stone-200">
          {partsOfAnswer(state.response).map((part, i) =>
            typeof part === 'string' ? (
              <RichMarkdown key={i} content={part} className="fairuz-preview-reading" />
            ) : (
              <img
                key={i}
                src={drawingUrl(part.drawingId!) ?? undefined}
                alt={
                  part.isSketch ? t`Your sketch` : t({ message: 'Image', context: 'attachment' })
                }
                className={`${PAPER} my-1 max-h-32 rounded-control`}
              />
            ),
          )}
        </div>
      ) : null}
      {!questions ? null : !checked ? (
        <p className="text-xs text-stone-500">
          <Trans comment="A quiz question whose answer has not been checked">Not checked yet</Trans>
        </p>
      ) : (!choice || isSeveral) && state?.outcome ? (
        <p className="text-xs text-stone-600">{t(OUTCOME_LABELS[state.outcome])}</p>
      ) : null}
    </div>
  );
}

/** How a quiz went, question by question; its size when it is not handed in. */
function Results({ quiz, runId }: { quiz: ArtifactOf<'assessment'>; runId: string | null }) {
  const { t } = useLingui();
  const state = useQuizState(quiz, runId);
  if (!state.submitted) {
    return (
      <>
        <Title>{quiz.title}</Title>
        <p className="text-xs text-stone-600">{summarizeArtifact(quiz)}</p>
      </>
    );
  }
  const { items } = state;
  const outcomes = items.map((item) => state.questions?.get(item.id)?.outcome ?? 'unanswered');
  const correct = outcomes.filter((outcome) => outcome === 'correct').length;
  return (
    <>
      <Title
        end={t({
          message: plural(
            { total: items.length },
            {
              one: `${ph({ correct })} of # correct`,
              other: `${ph({ correct })} of # correct`,
            },
          ),
          comment: 'Quiz score: {correct} questions right out of # questions',
        })}
      >
        {quiz.title}
      </Title>
      <ol className="space-y-1">
        {items.map((item, i) => {
          const outcome = outcomes[i] ?? 'unanswered';
          return (
            <li key={item.id} className="flex items-baseline gap-2 text-xs">
              <span className="flex w-3.5 shrink-0 justify-center text-stone-400">
                {outcome === 'correct' ? (
                  <TickGlyph className="h-2.5 w-3 text-correct" />
                ) : outcome === 'incorrect' ? (
                  <CrossGlyph className="size-2.5 text-red-700" />
                ) : (
                  <span aria-hidden>–</span>
                )}
                <span className="sr-only">{t(OUTCOME_LABELS[outcome])}</span>
              </span>
              <div
                className={`min-w-0 ${outcome === 'correct' ? 'text-stone-500' : 'text-stone-900'}`}
                dir="auto"
              >
                <RichMarkdown content={askedIn(item.prompt)} className="fairuz-prose-inherit" />
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** Its first page, and where the learner is in it. */
function Pdf({ pdf }: { pdf: Resource }) {
  const { t } = useLingui();
  const pages = usePageNames();
  const cover = usePagePreviewUrlBuilder()(pdf.id, 1);
  const count = pdf.pageCount;
  const page = pdf.lastPage ? pages.name(pdf.id, pdf.lastPage) : null;
  const size =
    count === null
      ? null
      : page
        ? t({
            message: plural(count, {
              one: `# page, you are on p. ${ph({ page })}`,
              other: `# pages, you are on p. ${ph({ page })}`,
            }),
            comment: 'Length of a PDF, and the page last read',
          })
        : t({ message: plural(count, { one: '# page', other: '# pages' }) });
  const chapters = chaptersNear(pdf);
  return (
    <div className="flex gap-3">
      {cover ? (
        <img
          src={cover}
          alt=""
          className={`${PAPER} h-28 w-auto min-w-16 shrink-0 self-start rounded-[2px] outline outline-stone-900/10`}
        />
      ) : null}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold" dir="auto">
          {pdf.title}
        </p>
        {size ? (
          <p className="text-xs text-stone-600">
            <bdi>{size}</bdi>
          </p>
        ) : null}
        {chapters.length > 0 ? (
          <ol className="mt-2 space-y-0.5 text-xs">
            {chapters.map(({ title, here, pageNum }) => (
              <li
                key={`${pageNum} ${title}`}
                dir="auto"
                aria-current={here || undefined}
                className={`truncate ${here ? 'font-medium text-stone-900' : 'text-stone-500'}`}
              >
                {title}
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    </div>
  );
}

/** The chapter being read, with the ones around it; the first chapters before it is opened. */
export function chaptersNear(
  pdf: Pick<Resource, 'toc' | 'lastPage'>,
  shown = 4,
): { title: string; pageNum: number; here: boolean }[] {
  const top = Math.min(...pdf.toc.map((entry) => entry.level));
  const chapters = pdf.toc.filter((entry) => entry.level === top);
  const { lastPage } = pdf;
  const here = lastPage ? chapters.findLastIndex((entry) => entry.pageNum <= lastPage) : -1;
  const start = Math.max(0, Math.min(here - 1, chapters.length - shown));
  return chapters.slice(start, start + shown).map(({ title, pageNum }, i) => ({
    title,
    pageNum,
    here: start + i === here,
  }));
}

function Note({ id, title }: { id: string; title: string }) {
  const { detail } = useNotePageDetailData(id);
  return (
    <>
      <Title>{title}</Title>
      {detail ? (
        <div dir="auto">
          <RichMarkdown content={startOf(detail.markdown)} className="fairuz-preview-reading" />
        </div>
      ) : null}
    </>
  );
}

/** How it starts, where that is a text for people. */
function ItemOfPlugin({ item }: { item: PluginItem }) {
  const words = useItemWords(item);
  return (
    <>
      <Title>{item.title}</Title>
      {words ? <RichMarkdown content={startOf(words)} /> : null}
    </>
  );
}
