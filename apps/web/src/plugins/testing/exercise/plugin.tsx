import {
  changeItem,
  definePlugin,
  type ItemViewProps,
  openItem,
  PageLink,
  type ToolCore,
  useWords,
} from 'fairuz';
import { placeOf, StartWork, useWork, WorkSheets } from 'fairuz/next';
import { type Exercise, finish, layOut, partsOf, type Sheet, type Step, takeIn } from './exercise';

/**
 * Exercises of a book, worked on line by line with the tutor, only for tests and for trying the
 * app out: it is not among the plugins that come with Fairuz. It has all that something to work on
 * can have, and is no study plan.
 */

const words = {
  done: { en: 'Done', fr: 'Terminé', ar: 'تم' },
  again: { en: 'Do it again', fr: 'Refaire', ar: 'أعد حلّه' },
  open: { en: 'Not right yet', fr: 'Pas encore juste', ar: 'ليس صحيحًا بعد' },
  none: {
    en: 'Select an exercise in a file and press “Work on it”.',
    fr: 'Sélectionnez un exercice dans un fichier, puis « Travailler dessus ».',
    ar: 'حدّد تمرينًا في ملف ثم اضغط «اعمل عليه».',
  },
};

const TITLE_CHARS = 60;
const titleOf = (text: string) =>
  text.length > TITLE_CHARS ? `${text.slice(0, TITLE_CHARS).trimEnd()}…` : text;

export default definePlugin({
  items: {
    sheet: {
      version: 1,
      View: SheetView,
      hasCover: true,
      toMarkdown: ({ exercises }: Sheet) =>
        exercises
          .map(
            ({ id, title, text, doneOn }) =>
              `## ${title} (${id}${doneOn ? ', done' : ''})\n${text}`,
          )
          .join('\n\n'),
      next: {
        work: {
          parts: partsOf,
          finish: (sheet: Sheet, id, { today }) => finish(sheet, id, today),
          quizTaken: takeIn,
        },
      },
    },
  },
  selection: {
    'work-on': {
      run: async (passage) => {
        const { text, file, page, projectId } = passage;
        const exercise: Exercise = {
          id: crypto.randomUUID(),
          title: titleOf(text),
          text,
          fileId: file.id,
          page,
          place: placeOf(passage),
          steps: [],
          doneOn: null,
        };
        const target = { kind: 'sheet', projectId, title: file.title.slice(0, 160) };
        const sheet = await changeItem<Sheet>(target, (data) => ({
          exercises: [...(data?.exercises ?? []), exercise],
        }));
        openItem(sheet.id);
      },
    },
  },
  tools: {
    exercise_steps: async ({ steps }: { steps: Omit<Step, 'id'>[] }, core: ToolCore) => {
      const { itemId, partId } = core.next.work!;
      await core.change<Sheet>({ kind: 'sheet', itemId }, (sheet) =>
        layOut(sheet ?? { exercises: [] }, partId, steps),
      );
      return `They see the ${steps.length} steps now, and are at the first that is new to them.`;
    },
  },
});

function SheetView({ item, data }: ItemViewProps<Sheet>) {
  const { say } = useWords();
  const places = useWork(item.id);
  const exercises = data?.exercises ?? [];
  const parts = partsOf({ exercises });
  if (exercises.length === 0) return <p style={{ padding: 24 }}>{say(words.none)}</p>;
  return (
    <ol style={{ padding: 24, display: 'grid', gap: 16 }}>
      {exercises.map(({ id, title, fileId, page, place, doneOn }, i) => (
        <li key={id} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <WorkSheets itemId={item.id} part={parts[i]!} width={48} />
          <bdi style={{ flex: 1 }}>{title}</bdi>
          {doneOn ? <span>{say(words.done)}</span> : null}
          {places?.get(id)?.review === 'open' ? <span>{say(words.open)}</span> : null}
          <PageLink
            fileId={fileId}
            page={page}
            passage={typeof place === 'string' ? place : place.words}
          />
          <StartWork itemId={item.id} partId={id} again={doneOn !== null}>
            {doneOn && !places?.get(id)?.isUnderWay ? say(words.again) : undefined}
          </StartWork>
        </li>
      ))}
    </ol>
  );
}
