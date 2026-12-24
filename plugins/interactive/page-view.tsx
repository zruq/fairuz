import {
  Button,
  changeItem,
  type ItemData,
  type ItemViewProps,
  Menu,
  openItem,
  type Translated,
  useTheme,
  useWords,
} from 'fairuz';
import { server } from 'fairuz/app';
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type PageData, readPage } from './page-data';
import { PageFrame, type StopReason } from './page-frame';
import * as words from './words';

const WHY_STOPPED: Record<StopReason, Translated> = {
  silent: words.silent,
  flood: words.flood,
  keyboard: words.keyboard,
  left: words.left,
};

/** An activity that Fairuz made, in its tab. */
export function PageView(props: ItemViewProps) {
  const { say } = useWords();
  const page = readPage(props.data);
  return page ? <OpenPage {...props} page={page} /> : <Notice>{say(words.nothingYet)}</Notice>;
}

function Notice({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex h-full flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-xs text-stone-600">{children}</p>
      {actions ? <div className="flex flex-wrap justify-center gap-2">{actions}</div> : null}
    </div>
  );
}

function OpenPage({
  item,
  page,
  readOnly,
  onChange,
  header,
  tutor,
}: ItemViewProps & { page: PageData }) {
  const { say, language, direction } = useWords();
  const theme = useTheme();

  /** What it remembers now. The page only gets it when it starts. */
  const saved = useRef(page.saved);
  const takenSteps = useRef(page.takenSteps);
  const [hasSaved, setHasSaved] = useState(page.saved !== null);
  /** Goes up when the page is to start from the beginning. */
  const [run, setRun] = useState(0);
  /** What the starts up to this one still say is not kept: the learner had it forgotten. */
  const forgotten = useRef(-1);
  const [address, setAddress] = useState<string | null>(null);
  const [cannotOpen, setCannotOpen] = useState(false);
  const [isStopped, setIsStopped] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** There is something to talk about. */
  const [hasTried, setHasTried] = useState(false);
  /** They went into the page since it started. What it says before that is not their doing. */
  const hasEntered = useRef(false);
  /** It said that they came to the end since it started. */
  const hasEnded = useRef(false);
  /** They pressed Done, and Fairuz is being told. */
  const isFinishing = useRef(false);
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);

  // Each start has an address of its own, with what is remembered by then in the page.
  const show = useEffectEvent(
    async () =>
      (await server.showPage!({
        title: item.title,
        page: page.page,
        saved: saved.current,
      })) as string,
  );
  useEffect(() => {
    let isOver = false;
    show().then(
      (next) => isOver || setAddress(next),
      () => isOver || setCannotOpen(true),
    );
    return () => {
      isOver = true;
    };
  }, [run]);

  // It goes with every message while it is true, also with the one that asks to fix it.
  useEffect(() => {
    tutor.onScreen(problem && say(words.problem, { problem }));
  }, [tutor, problem, say]);

  function start() {
    hasEntered.current = false;
    hasEnded.current = false;
    setAddress(null);
    setCannotOpen(false);
    setIsStopped(false);
    setProblem(null);
    setHasTried(false);
    setRun((n) => n + 1);
  }
  function save(next: string | null) {
    if (readOnly || next === saved.current) return;
    saved.current = next;
    setHasSaved(next !== null);
    keep();
  }
  const keep = () =>
    onChange(() => ({ ...page, saved: saved.current, takenSteps: takenSteps.current }));
  /** Fairuz goes on with a step by itself once, however they came to it. */
  async function noteTaken(step: string) {
    if (readOnly || takenSteps.current.includes(step)) return;
    takenSteps.current = [...takenSteps.current, step];
    if (isOpen.current) return keep();
    // The chat may have taken the place of this view.
    await changeItem<ItemData>({ kind: item.kind, itemId: item.id }, (data) => {
      const now = readPage(data);
      if (!now) throw new Error('Nothing is in it any more.');
      return { ...now, takenSteps: [...now.takenSteps, step] };
    }).catch(() => undefined);
  }
  async function finish(step: string) {
    // First, as it throws for the second click of a double one, while the first is still on its way.
    const isTold = tutor.next.finished();
    // Until there is something new to be done with.
    setHasTried(false);
    isFinishing.current = true;
    try {
      if (await isTold) await noteTaken(step);
    } finally {
      isFinishing.current = false;
    }
  }
  /**
   * Fairuz hears how it went and goes on with what it planned. Only the first time, only after they did
   * something in it, and once for each start: a page can say anything, and as often as it likes.
   */
  async function reachEnd() {
    const step = page.nextStep;
    if (readOnly || !step || takenSteps.current.includes(step)) return;
    if (!hasEntered.current || hasEnded.current || isFinishing.current) return;
    hasEnded.current = true;
    // When Fairuz could not be told, it is still to come, and theirs to bring with Done.
    if (!(await tutor.next.reachedEnd())) return;
    setHasTried(false);
    await noteTaken(step);
  }
  function forget() {
    forgotten.current = run;
    save(null);
    // Nor does Fairuz hear of it with their next message.
    tutor.happened(null);
    start();
  }

  const again = say(words.startAgain);
  const fix = (
    <Button onClick={() => tutor.start(say(words.pleaseFix, { title: item.title }))}>
      {say(words.askToFix)}
    </Button>
  );
  const buttons = (
    <>
      {hasSaved && !readOnly ? (
        <Menu
          trigger={<Button variant="ghost" icon="again" aria-label={again} title={again} />}
          items={[
            { label: again, icon: 'again', onSelect: start },
            { label: say(words.forget), icon: 'delete', onSelect: forget },
          ]}
        />
      ) : (
        <Button variant="ghost" icon="again" onClick={start} aria-label={again} title={again} />
      )}
      {page.nextStep ? (
        <Button
          variant={hasTried ? 'primary' : 'ghost'}
          icon="chat"
          onClick={() => void finish(page.nextStep!)}
        >
          {say(words.done)}
        </Button>
      ) : (
        <Button
          variant={hasTried ? 'primary' : 'ghost'}
          icon="chat"
          onClick={() => tutor.start(say(words.letsDiscuss, { title: item.title }))}
        >
          {say(words.discuss)}
        </Button>
      )}
    </>
  );

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      {header ? createPortal(buttons, header) : null}
      {problem && !isStopped ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 border-b border-stone-200 px-3 py-1.5 text-xs"
        >
          <p className="min-w-0 flex-1">{say(words.wentWrong)}</p>
          {fix}
        </div>
      ) : null}
      {isStopped ? (
        <Notice
          actions={
            <>
              <Button onClick={start}>{again}</Button>
              {fix}
            </>
          }
        >
          {say(words.closed)}
        </Notice>
      ) : cannotOpen ? (
        <Notice actions={<Button onClick={start}>{again}</Button>}>{say(words.cannotOpen)}</Notice>
      ) : address ? (
        <PageFrame
          key={address}
          title={item.title}
          address={address}
          look={{ dark: theme === 'dark', lang: language, dir: direction }}
          onSave={(next) => (run > forgotten.current ? save(next) : undefined)}
          onTried={(text) => {
            if (run <= forgotten.current) return;
            tutor.happened(text);
            setHasTried(true);
          }}
          onDone={() => (run > forgotten.current ? void reachEnd() : undefined)}
          // The first says what is wrong; those after it are often what came of that.
          onProblem={(text) => setProblem((first) => first ?? text)}
          onEnter={() => {
            hasEntered.current = true;
            openItem(item.id);
          }}
          onMoved={start}
          onStopped={(why) => {
            setIsStopped(true);
            setProblem(say(WHY_STOPPED[why]));
          }}
        />
      ) : (
        <Notice>{say(words.opening)}</Notice>
      )}
    </div>
  );
}
