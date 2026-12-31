import {
  type Artifact,
  type AssessmentPayload,
  type Crop,
  type GuidedReading,
  isByHeart,
  isLeftToFind,
  type Mistake,
  type MistakePayload,
  type NotePage,
  type PluginItem,
  type ProjectOverview,
  type QuizMark,
  type Resource,
  type Thread,
} from '@fairuz/contracts';
import type { Standing } from 'fairuz/next';
import { partAround, type PartOfFile, withoutOwnName } from '../../lib/outline.ts';
import type { ItemKind } from '../../plugins/plugin.ts';

/**
 * Everything in a project that is not a file, in one form: what it is, the file and page it
 * is about if any, and when it was made or last used.
 */
interface About {
  /** The key of its tab, or the id of a highlight. */
  key: string;
  title: string;
  fileId: string | null;
  page: number | null;
  /** ISO, in the learner's own time once it is shown. */
  at: string;
}

export interface HighlightThing extends About {
  kind: 'highlight';
  crop: Crop;
  /** What the learner wrote about it, in Markdown. */
  note: string;
}
export interface ChatThing extends About {
  kind: 'chat';
  thread: Thread;
  lastWords: string;
  /** The tutor's, and still without an answer. */
  question: string | null;
  reading: GuidedReading | null;
}
export interface NoteThing extends About {
  kind: 'note';
  note: NotePage;
}
export interface ItemThing extends About {
  kind: 'item';
  item: PluginItem;
  is: ItemKind;
  /** What its plugin says of how they stand with it, such as with the topics of a plan. */
  standing: Standing | null;
}
export interface QuizThing extends About {
  kind: 'quiz';
  artifact: Artifact;
  questions: number;
  /** Of the sitting it shows. Null before the first. */
  marks: readonly QuizMark[] | null;
  isSubmitted: boolean;
}
export interface MistakeThing extends About {
  kind: 'mistake';
  artifact: Artifact;
  isOver: boolean;
  said: string | null;
  /** Null while it is for them to find. */
  right: string | null;
  /** How many things they had wrong about it, and how many of these are cleared up. */
  points: number;
  cleared: number;
}
export type Thing = HighlightThing | ChatThing | NoteThing | ItemThing | QuizThing | MistakeThing;

export interface Lists {
  crops: readonly Crop[];
  threads: readonly Thread[];
  /** Also those of highlights. */
  notePages: readonly NotePage[];
  /** Of plugins that are on. */
  items: readonly PluginItem[];
  artifacts: readonly Artifact[];
  mistakes: readonly Mistake[];
  readings: readonly GuidedReading[];
  overview: ProjectOverview;
  kindOf: (item: PluginItem) => ItemKind | null;
  standingOf: (item: PluginItem) => Standing | null;
  chatTitle: (thread: Thread) => string;
}

export function thingsOf(lists: Lists): Thing[] {
  const { overview } = lists;
  const noteOn = new Map(
    lists.notePages.flatMap(({ anchor, excerpt }) => (anchor ? [[anchor.cropId, excerpt]] : [])),
  );
  const chats = new Map(overview.chats.map((chat) => [chat.threadId, chat]));
  const quizzes = new Map(overview.quizzes.map((quiz) => [quiz.artifactId, quiz]));
  const things: Thing[] = [
    // What the tutor marked, and what was only asked about, is no highlight of theirs.
    ...lists.crops
      .filter((crop) => !crop.byTutor && !crop.onlyAsked)
      .map((crop): HighlightThing => ({
        kind: 'highlight',
        key: crop.id,
        title: crop.extractedText.trim(),
        fileId: crop.resourceId,
        page: crop.pageNum,
        at: crop.createdAt,
        crop,
        note: noteOn.get(crop.id)?.trim() ?? '',
      })),
    ...lists.threads
      .filter((thread) => thread.messageCount > 0)
      .map((thread): ChatThing => ({
        kind: 'chat',
        key: `chat:${thread.id}`,
        title: lists.chatTitle(thread),
        fileId: thread.resourceId,
        page: thread.pageNum,
        at: thread.updatedAt,
        thread,
        lastWords: chats.get(thread.id)?.lastWords ?? '',
        question: chats.get(thread.id)?.question ?? null,
        reading: lists.readings.find(({ threadId }) => threadId === thread.id) ?? null,
      })),
    ...lists.notePages
      .filter(({ anchor }) => anchor === null)
      .map((note): NoteThing => ({
        kind: 'note',
        key: `note:${note.id}`,
        title: note.title,
        fileId: null,
        page: null,
        at: note.updatedAt,
        note,
      })),
    ...lists.items
      .filter((item) => !item.inNote)
      .flatMap((item): ItemThing[] => {
        const is = lists.kindOf(item);
        return is
          ? [
              {
                kind: 'item',
                key: `plugin_item:${item.id}`,
                title: item.title,
                ...placeOf(item),
                at: item.learnerUpdatedAt ?? item.createdAt,
                item,
                is,
                standing: lists.standingOf(item),
              },
            ]
          : [];
      }),
    ...lists.artifacts.map((artifact): Thing => {
      const about = {
        key: `artifact:${artifact.id}`,
        title: artifact.title,
        at: artifact.createdAt,
        artifact,
      };
      switch (artifact.primitive) {
        case 'assessment': {
          const quiz = quizzes.get(artifact.id);
          return {
            ...about,
            kind: 'quiz',
            // Not its pages: they could give an answer away.
            fileId: fileOfQuiz(artifact.payload),
            page: null,
            questions: artifact.payload.items.length,
            marks: quiz?.marks ?? null,
            isSubmitted: quiz?.isSubmitted ?? false,
          };
        }
        case 'mistake': {
          const mistake = lists.mistakes.find(({ artifactId }) => artifactId === artifact.id);
          return {
            ...about,
            kind: 'mistake',
            ...ofMistake(artifact.payload, mistake, lists.threads),
          };
        }
      }
    }),
  ];
  return things.sort((a, b) => b.at.localeCompare(a.at));
}

/** One about several places in a file is about the file, and about several files, about none. */
function placeOf({ signs }: PluginItem): Pick<About, 'fileId' | 'page'> {
  const [first] = signs;
  const isOneFile = signs.every(({ resourceId }) => resourceId === first?.resourceId);
  return {
    fileId: first && isOneFile ? first.resourceId : null,
    page: first && signs.length === 1 ? first.pageNum : null,
  };
}

/** Whether something is about a file, also when it is about others too. */
export const isAbout = (thing: Thing, fileId: string): boolean =>
  thing.fileId === fileId ||
  (thing.kind === 'item' && thing.item.signs.some(({ resourceId }) => resourceId === fileId));

const fileOfQuiz = ({ items }: AssessmentPayload): string | null =>
  items.find(({ citation }) => citation?.resourceId)?.citation?.resourceId ?? null;

function ofMistake(
  payload: MistakePayload,
  mistake: Mistake | undefined,
  threads: readonly Thread[],
): Pick<MistakeThing, 'fileId' | 'page' | 'isOver' | 'said' | 'right' | 'points' | 'cleared'> {
  const { points, toDo } = payload;
  const toRead = toDo.find((one) => one.kind === 'read');
  const chat = threads.find(({ id }) => id === mistake?.threadId);
  const shown = points.map((point) => ({
    said: point.said.at(-1)?.words ?? null,
    // Something to know by heart would be given away.
    right: isByHeart(point) || isLeftToFind(point, payload) ? null : point.right,
    isCleared: point.clearedAt !== null,
  }));
  // What they still get wrong, else what they did. Of one with nothing to show there is only the title.
  const [point] = shown
    .filter(({ said, right }) => said || right)
    .toSorted((a, b) => Number(a.isCleared) - Number(b.isCleared));
  return {
    fileId: toRead?.resourceId ?? chat?.resourceId ?? null,
    page: toRead?.pageNum ?? chat?.pageNum ?? null,
    isOver: mistake?.resolved ?? false,
    said: point?.said ?? null,
    right: point?.right ?? null,
    points: points.length,
    cleared: shown.filter(({ isCleared }) => isCleared).length,
  };
}

export type ThingSection = 'chats' | 'highlights' | 'notes' | 'aids' | 'mistakes';

/** What a plugin has goes by who makes it: the learner by hand, or the tutor. */
export const sectionOfKind = ({ askForNew }: Pick<ItemKind, 'askForNew'>): 'aids' | 'notes' =>
  askForNew ? 'aids' : 'notes';

/** Where it stands. */
export function sectionOf(thing: Thing): ThingSection {
  switch (thing.kind) {
    case 'chat':
      return 'chats';
    case 'highlight':
      return 'highlights';
    case 'note':
      return 'notes';
    case 'item':
      return sectionOfKind(thing.is);
    case 'mistake':
      return 'mistakes';
    default:
      return 'aids';
  }
}

/** Mistakes that are over are out of the way. */
export const inSection = (things: readonly Thing[], section: ThingSection): Thing[] =>
  things.filter(
    (thing) => sectionOf(thing) === section && !(thing.kind === 'mistake' && thing.isOver),
  );

/** What type of thing it is: one of a plugin goes by the plugin too, as two can have a kind of the same name. */
export const typeOf = (thing: Thing): string =>
  thing.kind === 'item' ? `${thing.item.pluginId}/${thing.item.kind}` : thing.kind;

export interface Begun {
  question: ChatThing | null;
  others: Array<ChatThing | QuizThing>;
}

/** What waits for the learner. Of the tutor's questions the last: an old one has settled itself. */
export function begunIn(things: readonly Thing[]): Begun {
  const isReading = (thing: ChatThing) => thing.reading !== null && thing.reading.stage !== 'done';
  const question = things.find((thing) => thing.kind === 'chat' && thing.question !== null);
  return {
    question: question?.kind === 'chat' ? question : null,
    others: things.filter(
      (thing): thing is ChatThing | QuizThing =>
        thing !== question &&
        ((thing.kind === 'chat' && isReading(thing)) ||
          (thing.kind === 'quiz' &&
            !thing.isSubmitted &&
            (thing.marks?.includes('answered') ?? false))),
    ),
  };
}

/** The file they were in last; the first one when they were in none yet. */
export const fileInUse = (files: readonly Resource[]): Resource | null =>
  files
    .filter((file) => file.lastViewedAt)
    .toSorted((a, b) => (b.lastViewedAt ?? '').localeCompare(a.lastViewedAt ?? ''))[0] ??
  files[0] ??
  null;

/** Those they were in last come first, and then the others as they are in the project. */
export const byLastUse = (files: readonly Resource[]): Resource[] =>
  files.toSorted((a, b) => (b.lastViewedAt ?? '').localeCompare(a.lastViewedAt ?? ''));

/** The page they were on, inside a file that has become shorter since. */
export const pageOf = ({ lastPage, pageCount }: Resource): number =>
  Math.min(lastPage ?? 1, pageCount);

/** The part of a file that a page is in, unless its name says no more than that of the file. */
export function partIn({ toc, title, pageCount }: Resource, page: number): PartOfFile | null {
  const part = partAround(withoutOwnName(toc), page, pageCount);
  return part && part.title !== title ? part : null;
}
