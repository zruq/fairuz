import {
  Button,
  definePlugin,
  Dialog,
  getWords,
  type ItemViewProps,
  TextField,
  type ToolCore,
  useWords,
} from 'fairuz';
import { type DayViewProps, getNow, keepDayFree, PickDay, useNow } from 'fairuz/next';
import { useEffect, useState } from 'react';
import {
  changeDay,
  daysOf,
  type Homework,
  standingOf,
  takenBack,
  type Task,
  written,
  type Written,
} from './homework';

/**
 * A list of homework, only for tests and for trying the app out: it is not among the plugins that come
 * with Fairuz. It has all that something with days can have, so that days are tried with more
 * than study plans.
 */

const due = { en: 'Due: {title}', fr: 'À rendre : {title}', ar: 'يُسلَّم: {title}' };
const dueOn = { en: 'Due on {day}.', fr: 'À rendre le {day}.', ar: 'يُسلَّم في {day}.' };
const newOne = { en: 'What is there to do?', fr: 'Que faut-il faire ?', ar: 'ما الواجب؟' };
const homework = { en: 'Homework', fr: 'Devoirs', ar: 'الواجبات' };
const toDo = {
  en: { one: '{count} to do', other: '{count} to do' },
  fr: { one: '{count} à faire', other: '{count} à faire' },
  ar: { other: '{count} للإنجاز' },
};
const isNew = {
  en: 'Fairuz wrote this list anew.',
  fr: 'Fairuz a réécrit cette liste.',
  ar: 'أعاد فيروز كتابة هذه القائمة.',
};
const undo = { en: 'Undo', fr: 'Annuler', ar: 'تراجع' };
const pick = { en: 'Pick a day', fr: 'Choisir un jour', ar: 'اختر يومًا' };
const whenDue = { en: 'When is it due?', fr: 'C’est pour quand ?', ar: 'متى موعد تسليمه؟' };
const add = { en: 'Add', fr: 'Ajouter', ar: 'إضافة' };

export default definePlugin({
  items: {
    list: {
      version: 1,
      View: ListView,
      toMarkdown: ({ tasks }: Homework) =>
        tasks
          .map((t) => `- [${t.doneOn ? 'x' : ' '}] ${t.title}${t.due ? `, due ${t.due}` : ''}`)
          .join('\n'),
      next: {
        days: (data: Homework, now) => daysOf(data, now, (title) => getWords().say(due, { title })),
        changeDay,
        DayView: WhenDue,
        standing: (data: Homework) => {
          const { say, count } = getWords();
          return standingOf(data, say(homework), (open) => count(toDo, open));
        },
      },
    },
  },
  tools: { homework_write: writeList },
});

async function writeList(input: Written, core: ToolCore) {
  let before: string[] = [];
  const { id } = await core.change<Homework>({ kind: 'list', title: input.title }, (data) => {
    before = data?.freeDays ?? [];
    return written(data, input);
  });
  const { today } = await getNow();
  await keepFree(id, before, input.freeDays, today);
  return `Saved: ${input.tasks.length} tasks.`;
}

/** The days that come with a list are others now. Those that have passed stay as they were. */
async function keepFree(id: string, before: string[], days: string[], today: string) {
  const isAhead = (day: string) => day >= today;
  // A day that is no longer among them goes, unless it is theirs by now.
  const gone = before.filter((day) => !days.includes(day));
  await keepDayFree(gone.filter(isAhead), false, id);
  await keepDayFree(days.filter(isAhead), true, id);
}

function WhenDue({ data, entryId }: DayViewProps<Homework>) {
  const { say, date } = useWords();
  const task = data.tasks.find(({ id }) => id === entryId);
  if (!task?.due) return null;
  const day = date(`${task.due}T12:00:00Z`, { weekday: 'long', day: 'numeric', month: 'long' });
  return <p style={{ marginBlockStart: 12, fontSize: 14 }}>{say(dueOn, { day })}</p>;
}

function ListView({ item, data, readOnly, onChange, onReady }: ItemViewProps<Homework>) {
  const { say, date } = useWords();
  const { today } = useNow();
  const [asking, setAsking] = useState<string | null>(null);
  const [rewritten, setRewritten] = useState(data?.rewritten ?? null);
  const [tasks, setTasks] = useState<Task[]>(data?.tasks ?? []);
  const [title, setTitle] = useState('');
  const change = (next: Task[]) => {
    setTasks(next);
    onChange(() => ({ ...data, rewritten, tasks: next }));
  };
  const isRewritten = rewritten !== null && rewritten !== 'taken back';
  // Also once that was taken back: Fairuz would offer to do so again.
  const handlesTutorChange = rewritten !== null;
  useEffect(() => {
    // It takes back the days as well, which Fairuz would know nothing of.
    onReady({ next: { handlesTutorChange } });
    return () => onReady(null);
  }, [onReady, handlesTutorChange]);
  const goBack = () => {
    const next = takenBack({ ...data, rewritten, tasks });
    setTasks(next.tasks);
    setRewritten('taken back');
    onChange(() => next);
    // When it can't, Fairuz says so, and they are in the calendar.
    void keepFree(item.id, data?.freeDays ?? [], next.freeDays ?? [], today).catch(() => undefined);
  };
  const set = (id: string, more: Partial<Task>) =>
    change(tasks.map((task) => (task.id === id ? { ...task, ...more } : task)));
  return (
    <div style={{ padding: 16, display: 'grid', gap: 8, alignContent: 'start' }}>
      {isRewritten ? (
        <p role="status">
          {say(isNew)}{' '}
          <Button disabled={readOnly} onClick={goBack}>
            {say(undo)}
          </Button>
        </p>
      ) : null}
      {tasks.map((task) => (
        <label key={task.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            type="checkbox"
            className="fairuz-checkbox"
            disabled={readOnly}
            checked={task.doneOn !== null}
            onChange={(e) =>
              set(task.id, {
                doneOn: e.target.checked ? new Date().toLocaleDateString('sv') : null,
              })
            }
          />
          <bdi style={{ flex: 1 }}>{task.title}</bdi>
          <Button disabled={readOnly} onClick={() => setAsking(task.id)}>
            {task.due ? date(`${task.due}T12:00:00Z`) : say(pick)}
          </Button>
        </label>
      ))}
      {asking ? (
        <Dialog title={say(whenDue)} onClose={() => setAsking(null)}>
          <PickDay
            label={say(whenDue)}
            value={tasks.find(({ id }) => id === asking)?.due ?? null}
            min={today}
            onPick={(due) => {
              set(asking, { due });
              setAsking(null);
            }}
          />
        </Dialog>
      ) : null}
      <form
        style={{ display: 'flex', gap: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          const id = crypto.randomUUID();
          const task = { id, title: title.trim(), minutes: 30, due: null, on: null, doneOn: null };
          change([...tasks, task]);
          setTitle('');
        }}
      >
        <TextField label={say(newOne)} value={title} onChange={setTitle} />
        <Button type="submit" disabled={readOnly}>
          {say(add)}
        </Button>
      </form>
    </div>
  );
}
