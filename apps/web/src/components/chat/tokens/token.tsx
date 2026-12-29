import { useLingui } from '@lingui/react/macro';
import type { ComponentType, ReactNode } from 'react';
import { itemKind } from '../../../plugins/plugins.ts';
import { CrossGlyph, TickGlyph } from '../../artifacts/quiz/ink.tsx';
import { askedIn } from '../../artifacts/quiz/quiz-logic.ts';
import {
  ChatIcon,
  CropIcon,
  FileIcon,
  ImageIcon,
  NoteIcon,
  QuizIcon,
  QuoteIcon,
} from '../../ui/icons.tsx';
import { chatDisplayTitle } from '../../../lib/side-chat.ts';
import { artifactIcon, noteIcon } from '../../primitive-icons.ts';
import type { ChatItem, ItemRef } from './chat-items.tsx';
import { Corners, PAPER, PictureStart, usePictureText } from './cutting.tsx';
import { linksAsWords } from '../../../lib/rich-text.ts';
import { writtenLine } from '../../../lib/written-line.ts';
import { MathLabel } from './math-label.tsx';
import { useQuizState } from './use-quiz-state.ts';

type Icon = ComponentType<{ size?: number; className?: string }>;

const REF_ICONS = {
  capture: CropIcon,
  drawing: ImageIcon,
  quiz: QuizIcon,
  quote: QuoteIcon,
  report: FileIcon,
  pdf: FileIcon,
  plugin_item: FileIcon,
  note: NoteIcon,
  chat: ChatIcon,
  // Gone, and what kind it was with it.
  artifact: NoteIcon,
} satisfies Record<ItemRef['kind'], Icon>;

/** More of a quote than a token has room for. */
const MOST_QUOTED = 160;

const BASE = 'fairuz-token relative mx-px inline-flex h-5 max-w-full items-center';
const ACTIVE = 'outline-2 outline-nuqta';

/**
 * An item small enough to be a word of the sentence. What it looks like says what it is:
 * highlighted words are from a PDF, a picture is itself, and turquoise is something in the project.
 */
export function Token({
  item,
  label,
  active = false,
}: {
  item: ChatItem;
  /** What it was called when the message was written, in case it is gone. */
  label: string;
  active?: boolean;
}) {
  const ring = active ? ACTIVE : '';
  switch (item.kind) {
    case 'passage':
      return <PassageToken item={item} ring={ring} />;
    case 'area':
    case 'image':
      if (!item.url) {
        return (
          <Named
            icon={REF_ICONS[item.kind === 'area' ? 'capture' : 'drawing']}
            ring={ring}
            label={label}
          />
        );
      }
      return item.kind === 'area' ? (
        <span className={`${PAPER} ${BASE} px-1 ${ring}`}>
          <img src={item.url} alt={label} className="h-4.5 w-auto max-w-24 object-contain" />
          <Corners />
        </span>
      ) : (
        <span className={`${BASE} rounded-[3px] ${ring}`}>
          <img
            src={item.url}
            alt={label}
            className="h-full w-auto max-w-24 rounded-[3px] bg-[#ffffff] object-cover outline outline-stone-900/10 -outline-offset-1"
          />
        </span>
      );
    case 'quiz':
      return <QuizToken item={item} ring={ring} label={label} />;
    case 'pdf':
      return <Named icon={FileIcon} ring={ring} label={item.pdf.title} />;
    case 'plugin_item': {
      const icon = itemKind(item.item)?.icon ?? REF_ICONS.plugin_item;
      return <Named icon={icon} ring={ring} label={item.item.title} />;
    }
    case 'report': {
      const icon = (item.item && itemKind(item.item)?.icon) ?? REF_ICONS.report;
      return <Named icon={icon} ring={ring} label={label} />;
    }
    case 'note':
      return <Named icon={noteIcon(item.note)} ring={ring} label={item.note.title} />;
    case 'artifact':
      return <Named icon={artifactIcon(item.artifact)} ring={ring} label={item.artifact.title} />;
    case 'chat':
      return <Named icon={ChatIcon} ring={ring} label={chatDisplayTitle(item.chat)} />;
    case 'quote':
      return (
        <Named
          icon={QuoteIcon}
          ring={ring}
          label={<MathLabel text={linksAsWords(item.text).slice(0, MOST_QUOTED)} />}
        />
      );
    case 'unknown':
      return <Named icon={REF_ICONS[item.of]} ring={ring} label={label} />;
  }
}

function PassageToken({
  item: { crop, page, url },
  ring,
}: {
  item: Extract<ChatItem, { kind: 'passage' | 'area' }>;
  ring: string;
}) {
  const { t } = useLingui();
  const picture = usePictureText(crop, url);
  const words = crop.extractedText.slice(0, 80);
  return (
    <span className={`${PAPER} ${BASE} gap-1 rounded-[3px] bg-[#ffeb9e]! px-1 ${ring}`}>
      {picture ? (
        <>
          <PictureStart text={picture} maxWidth={92} />
          <span className="sr-only">{words}</span>
        </>
      ) : (
        <span className="max-w-24 truncate font-reading text-xs" dir="auto">
          {crop.written ? <MathLabel text={writtenLine(crop.written).slice(0, 200)} /> : words}
        </span>
      )}
      <span className="text-2xs whitespace-nowrap text-[#6a5a1c]">
        {t({ message: `p. ${page}`, comment: 'Short page reference after a quoted passage' })}
      </span>
    </span>
  );
}

function QuizToken({
  item: { quiz, ref },
  label,
  ring,
}: {
  item: Extract<ChatItem, { kind: 'quiz' }>;
  label: string;
  ring: string;
}) {
  const { t } = useLingui();
  const { questions, items } = useQuizState(ref.itemId ? quiz : null, ref.runId);
  const question = items.find((i) => i.id === ref.itemId);
  const outcome = question ? questions?.get(question.id)?.outcome : null;
  return (
    <Named
      icon={QuizIcon}
      ring={ring}
      label={
        question ? <MathLabel text={askedIn(question.prompt)} /> : ref.itemId ? label : quiz.title
      }
    >
      {outcome === 'correct' ? (
        <TickGlyph className="ms-0.5 h-2.5 w-3 shrink-0 text-correct" />
      ) : null}
      {outcome === 'incorrect' ? (
        <CrossGlyph className="ms-0.5 size-2.5 shrink-0 text-red-700" />
      ) : null}
      {outcome === 'correct' || outcome === 'incorrect' ? (
        <span className="sr-only">
          {outcome === 'correct'
            ? t({ message: 'Correct', context: 'quiz outcome' })
            : t({ message: 'Incorrect', context: 'quiz outcome' })}
        </span>
      ) : null}
    </Named>
  );
}

function Named({
  icon: ItemIcon,
  label,
  ring,
  children,
}: {
  icon: Icon;
  label: ReactNode;
  ring: string;
  children?: ReactNode;
}) {
  return (
    <span
      className={`${BASE} gap-1 rounded-[8px] bg-chosen-wide px-1.5 font-medium text-chosen-words [corner-shape:squircle] ${ring}`}
    >
      <ItemIcon size={13} className="shrink-0 opacity-75" />
      {/* `relative`: what is only read aloud is cut with the rest, and widens no chat. */}
      <span className="relative max-w-36 truncate" dir="auto">
        {label}
      </span>
      {children}
    </span>
  );
}
