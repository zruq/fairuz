// @vitest-environment jsdom
import { type AssessmentItem, EMPTY_ANSWER } from '@fairuz/contracts';
import {
  type ComponentType,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { QuizQuestion } from '../components/artifacts/quiz/quiz-question.tsx';
import { Contained, StartsAgain } from '../components/contained.tsx';
import { NoteEditor } from '../components/notes/note-editor.tsx';
import { PluginSwitches } from './testing/switches.tsx';
import { saveAllEditors, saveUnsavedItems } from '../state/autosave.ts';
import { saveBeforeClose } from '../state/save-before-close.ts';
import { isItemData } from './items/item-content.ts';
import { ItemStage } from './items/item-stage.tsx';
import type { ItemKind, ItemViewProps, Plugin } from './plugin.ts';
import { PluginPageView } from './plugin-page.tsx';
import { allPlugins, replacePlugins } from './plugins.ts';
import { notable } from './testing/deck.tsx';
import { deckItem, layNothingOut, setUpWindow, settle, show } from './testing/window.tsx';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

/** Its own way to draw is an entry in a menu that opens while typing. */
vi.mock('../components/composer/smart-composer.tsx', async (original) => ({
  ...(await original<object>()),
  SmartComposer: ({ onSketch }: { onSketch?: () => void }) => (
    <button type="button" onClick={onSketch}>
      Sketch
    </button>
  ),
}));

/** What a plugin breaks stays in its own place, and nothing that was saved is lost with it. */

setUpWindow();

const { id } = deckItem();
const SAVED = '{"cards":["ser"]}';
const STOPPED = '“Decks” stopped working.';
const deck = notable.items!.deck!;

/** The decks, with something else about them. */
const decksWith = (kind: Partial<ItemKind>, more: Partial<Plugin> = {}): Plugin => ({
  ...notable,
  ...more,
  items: { deck: { ...deck, ...kind } },
});

const tab = <ItemStage itemId={id} onClose={() => undefined} />;
const openTab = (page = tab) => show([deckItem()], page, { [id]: SAVED });

let said: Mock<typeof console.error>;
beforeEach(() => {
  // React and the app log all that is thrown here.
  said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => said.mockRestore());

/** Whether the views below throw. */
let isBroken = true;
beforeEach(() => {
  isBroken = true;
});

describe('a view that throws', () => {
  it('says so in its place, and works again once it can', async () => {
    const View = (props: ItemViewProps) => {
      if (isBroken) throw new Error('It broke.');
      return <deck.View {...props} />;
    };
    replacePlugins([decksWith({ View })]);
    const t = await openTab(
      <>
        <p>The rest</p>
        {tab}
      </>,
    );
    expect(t.host.querySelector('[role="alert"]')!.textContent).toContain(STOPPED);
    expect(t.host.textContent).toContain('The rest');
    // Of the tab, so it can still be renamed, copied and deleted.
    expect(t.button('Options for Verbs')).toBeDefined();
    await t.press('Try again');
    expect(t.host.textContent).toContain(STOPPED);

    isBroken = false;
    await t.press('Try again');
    expect(t.host.textContent).not.toContain(STOPPED);
    expect([...t.host.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['ser']);
    expect(t.updates).toEqual([]);
  });

  it('can be turned off with its plugin from there', async () => {
    const View = () => {
      throw new Error('It broke.');
    };
    replacePlugins([decksWith({ View })]);
    const t = await openTab(
      <>
        <PluginSwitches />
        {tab}
      </>,
    );
    expect(t.button('Decks')!.getAttribute('aria-checked')).toBe('true');
    await t.press('Turn off');
    expect(t.switches).toEqual({ flashcards: false });
    expect(t.button('Decks')!.getAttribute('aria-checked')).toBe('false');
    expect(t.host.textContent).toContain('“Decks” is turned off in Settings.');
    expect(t.data.get(id)).toBe(SAVED);
  });

  it('is said in the same place when what was saved can’t be read, and can be turned off', async () => {
    const upgrade = () => {
      throw new Error('That is too old.');
    };
    replacePlugins([decksWith({ version: 2, upgrade })]);
    const t = await openTab();
    expect(t.host.querySelector('[role="alert"]')!.textContent).toContain(STOPPED);
    expect(t.button('Options for Verbs')).toBeDefined();
    await t.press('Turn off');
    expect(t.switches).toEqual({ flashcards: false });
    expect(t.data.get(id)).toBe(SAVED);
  });

  /** Throws as soon as there are three cards. */
  const TwoAtMost = (props: ItemViewProps) => {
    const [count, setCount] = useState(0);
    if (count > 2) throw new Error('Too many.');
    return (
      <deck.View
        {...props}
        onChange={(read) => {
          props.onChange(read);
          setCount((read().cards as string[]).length);
        }}
      />
    );
  };

  it('has what the learner did just before saved', async () => {
    replacePlugins([decksWith({ View: TwoAtMost })]);
    const t = await openTab();
    await settle(() => {
      const button = t.button('Add a card')!;
      for (const type of ['pointerdown', 'pointerup']) {
        button.dispatchEvent(new Event(type, { bubbles: true }));
      }
    });
    await t.press('Add a card');
    await t.press('Add a card');
    expect(t.host.textContent).toContain(STOPPED);
    expect(t.data.get(id)).toBe('{"cards":["ser","Card 2","Card 3"]}');
    // And it is what the next one starts from.
    await t.press('Try again');
    expect(t.host.querySelectorAll('li')).toHaveLength(3);
  });

  it('never saves what it says by itself on the way down', async () => {
    /** As one that can't read what was saved, takes it for empty, and falls over that. */
    const View = ({ onChange }: ItemViewProps) => {
      const [isEmpty, setIsEmpty] = useState(false);
      useEffect(() => {
        onChange(() => ({ cards: [] }));
        setIsEmpty(true);
        return () => onChange(() => ({ cards: ['from the end of it'] }));
      }, [onChange]);
      if (isEmpty) throw new Error('No cards.');
      return null;
    };
    replacePlugins([decksWith({ View })]);
    const t = await openTab();
    expect(t.host.textContent).toContain(STOPPED);
    await t.press('Try again');
    await t.render(null);
    await settle();
    expect(t.updates).toEqual([]);
    expect(t.data.get(id)).toBe(SAVED);
  });

  describe('and took what was saved for empty before that', () => {
    /** Says it as it opens, or at every change of its own, as one in an effect without a list. */
    const viewThat = ({ repeats = false, ms }: { repeats?: boolean; ms?: number }) =>
      function Confused({ onChange }: ItemViewProps) {
        const [clicks, setClicks] = useState(0);
        const isFirst = useRef(true);
        useEffect(() => {
          if (isFirst.current || repeats) onChange(() => ({ cards: [] }));
          isFirst.current = false;
        });
        useEffect(() => {
          if (ms === undefined) return;
          const timer = setTimeout(() => setClicks(2), ms);
          return () => clearTimeout(timer);
        }, []);
        if (clicks > 1) throw new Error('No cards.');
        return (
          <button type="button" onClick={() => setClicks(clicks + 1)}>
            Next card
          </button>
        );
      };

    it.each([false, true])(
      'is not saved once the learner clicks (says it again: %s)',
      async (repeats) => {
        replacePlugins([decksWith({ View: viewThat({ repeats }) })]);
        const t = await openTab();
        await t.press('Next card');
        await t.press('Next card');
        expect(t.host.textContent).toContain(STOPPED);
        await settle(saveAllEditors);
        expect(t.updates).toEqual([]);
        expect(t.data.get(id)).toBe(SAVED);
      },
    );

    it('is not saved by itself, a while before it throws', async () => {
      replacePlugins([decksWith({ View: viewThat({ ms: 1_000 }) })]);
      const t = await openTab();
      await vi.waitFor(
        async () => {
          await settle();
          expect(t.host.textContent).toContain(STOPPED);
        },
        { timeout: 3_000 },
      );
      expect(t.updates).toEqual([]);
      expect(t.data.get(id)).toBe(SAVED);
    });
  });

  it('gets the same functions for as long as it is open, also while it is saved', async () => {
    const given = new Set<unknown>();
    const View = (props: ItemViewProps) => {
      given.add(props.onChange);
      return <deck.View {...props} />;
    };
    replacePlugins([decksWith({ View })]);
    const t = await openTab();
    await t.press('Add a card');
    await settle(() => void saveAllEditors());
    await settle();
    expect(t.updates).toHaveLength(1);
    expect(given.size).toBe(1);
  });

  it('does not save what a used view says while it is taken down', async () => {
    const View = (props: ItemViewProps) => {
      const { onChange } = props;
      const [isOver, setIsOver] = useState(false);
      useLayoutEffect(() => () => onChange(() => ({ cards: [] })), [onChange]);
      if (isOver) throw new Error('Over.');
      return (
        <>
          <deck.View {...props} />
          <button type="button" onClick={() => setIsOver(true)}>
            End
          </button>
        </>
      );
    };
    replacePlugins([decksWith({ View })]);
    const t = await openTab();
    await t.press('Add a card');
    await t.press('End');
    expect(t.host.textContent).toContain(STOPPED);
    expect(t.data.get(id)).toBe('{"cards":["ser","Card 2"]}');
  });

  it('keeps what the tutor changed after it stopped, and shows it', async () => {
    const View = (props: ItemViewProps) => {
      if (props.data !== null && (props.data.cards as string[]).length === 1)
        throw new Error('One card.');
      return <deck.View {...props} />;
    };
    replacePlugins([decksWith({ View })]);
    const t = await openTab();
    expect(t.host.textContent).toContain(STOPPED);
    await t.toolAnswer('flashcards_add', { itemId: id, cards: ['ir'] });
    await settle();
    expect(t.host.querySelectorAll('li')).toHaveLength(2);
    expect(t.data.get(id)).toBe('{"cards":["ser","ir"]}');
  });

  const Throws = () => {
    throw new Error('It broke.');
  };
  const openInNote = async (View: ItemKind['View'] = Throws) => {
    layNothingOut();
    replacePlugins([decksWith({ View })]);
    const attrs = { itemId: id, pluginId: 'flashcards', kind: 'deck', caption: '', height: 300 };
    const content = JSON.stringify({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Before' }] },
        { type: 'pluginItem', attrs },
      ],
    });
    const t = await show(
      [deckItem({ inNote: true, notePageId: 'np_1' })],
      <NoteEditor
        projectId="p"
        notePageId="np_1"
        noteTitle="Spanish"
        initialContent={content}
        initialMarkdown=""
        resources={[]}
        onSave={async () => undefined}
        onJumpToPage={() => undefined}
        onUploadImage={() => new Promise(() => {})}
        resolveDrawingUrl={() => null}
        resolveCropUrl={() => null}
      />,
      { [id]: SAVED },
    );
    await settle(() => t.host.querySelector<HTMLElement>('[title="Click to edit"]')!.click());
    await settle();
    expect(t.host.textContent).toContain('Before');
    const block = () => t.host.querySelector('figure')!;
    expect(block().draggable).toBe(false);
    return { ...t, block };
  };

  it('can be closed in a note, which goes on', async () => {
    const t = await openInNote();
    expect(t.host.textContent).toContain(STOPPED);
    await t.press('Done');
    expect(t.host.textContent).not.toContain(STOPPED);
    expect(t.host.textContent).toContain('Before');
    expect(t.data.get(id)).toBe(SAVED);
  });

  it('can be discarded in a note when it can’t say what it has, also after the tutor', async () => {
    const t = await openInNote(function Mute(props) {
      return (
        <>
          <deck.View {...props} />
          <button type="button" onClick={() => props.onChange(() => null as never)}>
            Say nothing
          </button>
        </>
      );
    });
    await t.toolAnswer('flashcards_add', { itemId: id, cards: ['ir'] });
    await settle();
    await t.press('Say nothing');
    await t.press('Done');
    // It is open still, and says why.
    expect(t.host.textContent).toContain('Could not save this.');
    expect(t.block().draggable).toBe(false);
    await t.press('Discard');
    expect(t.block().draggable).toBe(true);
    expect(t.data.get(id)).toBe(SAVED);
  });

  it('leaves a closed block when it is turned off in a note', async () => {
    const t = await openInNote();
    await t.press('Turn off');
    expect(t.host.textContent).not.toContain(STOPPED);
    expect(t.host.textContent).toContain('“Decks” is turned off in Settings.');
    // It can be moved again, as any other.
    expect(t.block().draggable).toBe(true);
  });
});

describe('a view that says something late', () => {
  /** What it still has to say. */
  let late: (() => void)[] = [];
  beforeEach(() => {
    late = [];
  });
  /** Waits for a pause itself, as core does already. */
  const Late = ({ data, onChange }: ItemViewProps) => {
    const [cards, setCards] = useState(() => data?.cards as string[]);
    const change = (next: string[], isLate: boolean) => {
      setCards(next);
      const say = () => onChange(() => ({ cards: next }));
      if (isLate) late.push(say);
      else say();
    };
    return (
      <>
        <ul>
          {cards.map((card) => (
            <li key={card}>{card}</li>
          ))}
        </ul>
        <button type="button" onClick={() => change([...cards, 'late'], true)}>
          Add late
        </button>
        <button type="button" onClick={() => change([...cards, 'at once'], false)}>
          Add at once
        </button>
      </>
    );
  };
  /** The pause is over, and what came of it is saved, also of an item that has closed. */
  const sayAndSave = async () => {
    await settle(() => {
      for (const say of late.splice(0)) say();
    });
    await settle(() => void saveUnsavedItems());
  };

  it('is not heard once it started again', async () => {
    replacePlugins([decksWith({ View: Late })]);
    const t = await openTab();
    await t.press('Add late');
    await t.toolAnswer('flashcards_add', { itemId: id, cards: ['ir'] });
    await t.press('Add at once');
    await sayAndSave();
    expect(t.data.get(id)).toBe('{"cards":["ser","ir","at once"]}');
    expect([...t.host.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'ser',
      'ir',
      'at once',
    ]);
  });

  it('is heard after it closed, unless the item was changed since', async () => {
    replacePlugins([decksWith({ View: Late })]);
    const t = await openTab();
    await t.press('Add late');
    await t.render(null);
    await sayAndSave();
    expect(t.data.get(id)).toBe('{"cards":["ser","late"]}');

    await t.render(tab);
    await vi.waitFor(async () => {
      await settle();
      expect(t.button('Add late')).toBeDefined();
    });
    await t.press('Add late');
    await t.render(null);
    await t.toolAnswer('flashcards_add', { itemId: id, cards: ['ir'] });
    await sayAndSave();
    expect(t.data.get(id)).toBe('{"cards":["ser","late","ir"]}');
  });
});

it('saves the first thing the learner does, also when that is what the view said by itself', async () => {
  const View = ({ data, onChange, onReady }: ItemViewProps) => {
    const [cards, setCards] = useState(() => data?.cards as string[]);
    useEffect(() => {
      onChange(() => ({ cards }));
      onReady({
        show: (after) => {
          setCards(after.cards as string[]);
          return after;
        },
      });
      // oxlint-disable-next-line react/exhaustive-deps
    }, []);
    const remove = () => {
      const next = cards.slice(0, -1);
      setCards(next);
      onChange(() => ({ cards: next }));
    };
    return (
      <button type="button" onClick={remove}>
        Remove
      </button>
    );
  };
  replacePlugins([decksWith({ View })]);
  const t = await openTab();
  await t.toolAnswer('flashcards_add', { itemId: id, cards: ['ir'] });
  expect(t.data.get(id)).toBe('{"cards":["ser","ir"]}');
  await t.press('Remove');
  await settle(saveAllEditors);
  expect(t.data.get(id)).toBe(SAVED);
});

describe('a view with a frame, where core sees nothing of what is done', () => {
  let change = (_card: string) => {};
  let now = 0;
  let clock: Mock<typeof performance.now>;
  beforeEach(() => {
    now = 0;
    clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  });
  afterEach(() => {
    clock.mockRestore();
    vi.useRealTimers();
  });
  const openFrame = async () => {
    const View = ({ onChange }: ItemViewProps) => {
      change = (card) => onChange(() => ({ cards: [card] }));
      return <iframe title="Cards" tabIndex={0} />;
    };
    replacePlugins([decksWith({ View })]);
    const t = await openTab();
    const frame = t.host.querySelector('iframe')!;
    const saved = async () => {
      await settle(saveAllEditors);
      return t.data.get(id);
    };
    /** As the browser: the window has no focus while a frame has it. */
    const focus = () =>
      settle(() => {
        frame.focus();
        window.dispatchEvent(new Event('blur'));
      });
    return { frame, focus, saved };
  };
  const justDone = (isActive: boolean) =>
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive } });

  it('counts a click in it', async () => {
    const t = await openFrame();
    await settle(() => change('by itself'));
    expect(await t.saved()).toBe(SAVED);
    justDone(true);
    await t.focus();
    vi.spyOn(t.frame, 'matches').mockReturnValue(true);
    await settle(() => change('from the frame'));
    expect(await t.saved()).toBe('{"cards":["from the frame"]}');
  });

  it('does not count that it took the focus as it opened, until they do something there', async () => {
    const t = await openFrame();
    await t.focus();
    // They clicked just now, and that was to open it.
    justDone(true);
    await settle(() => change('by itself'));
    await vi.advanceTimersByTimeAsync((now = 4_000));
    expect(await t.saved()).toBe(SAVED);
    justDone(false);
    await vi.advanceTimersByTimeAsync((now = 6_000));
    expect(await t.saved()).toBe(SAVED);
    // A key, which only the frame hears. What the view says of it may come at any time.
    justDone(true);
    await vi.advanceTimersByTimeAsync(1_000);
    justDone(false);
    await settle(() => change('from the frame'));
    expect(await t.saved()).toBe('{"cards":["from the frame"]}');
  });

  it('saves what it said before that was known', async () => {
    const t = await openFrame();
    await t.focus();
    justDone(true);
    now = 2_000;
    await settle(() => change('from the frame'));
    expect(await t.saved()).toBe(SAVED);
    now = 6_000;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await t.saved()).toBe('{"cards":["from the frame"]}');
  });
});

describe('a view that listens for keys on the window', () => {
  const View = ({ data, onChange, controls }: ItemViewProps) => {
    const [cards, setCards] = useState(() => (data?.cards as string[]) ?? []);
    useEffect(() => {
      const grade = ({ key }: KeyboardEvent) => {
        const next = [...cards, `graded ${key}`];
        setCards(next);
        onChange(() => ({ cards: next }));
      };
      window.addEventListener('keydown', grade);
      return () => window.removeEventListener('keydown', grade);
    }, [cards, onChange]);
    return (
      <>
        {controls}
        <p>{cards.join()}</p>
      </>
    );
  };
  const type = (key: string, on: Element = document.body) =>
    settle(() => on.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
  beforeEach(() => replacePlugins([decksWith({ View })]));

  it('has saved what they do without a click in it', async () => {
    const t = await openTab();
    await type('1');
    await type('2');
    await t.render(null);
    await settle();
    expect(t.data.get(id)).toBe('{"cards":["ser","graded 1","graded 2"]}');
  });

  it('does not make what is typed elsewhere work in the item', async () => {
    const t = await openTab(
      <>
        {tab}
        <textarea />
      </>,
    );
    await type('1', t.host.querySelector('textarea')!);
    await t.render(null);
    await settle();
    expect(t.data.get(id)).toBe(SAVED);
  });
});

describe('a view that fails to say what it has', () => {
  /** What `read` gives from the second time something changed. */
  const viewThat = (fails: () => unknown) =>
    function Forgets({ onChange, onReady }: ItemViewProps) {
      const times = useRef(0);
      useEffect(() => onReady({}), [onReady]);
      const change = () => {
        const isLast = ++times.current > 1;
        onChange(() => (isLast ? (fails() as never) : { cards: ['mine'] }));
      };
      return (
        <button type="button" onClick={change}>
          Change
        </button>
      );
    };

  it.each([
    [
      'throws',
      () => {
        throw new Error('Gone.');
      },
    ],
    ['gives nothing', () => null],
    ['gives a promise', () => Promise.resolve({ cards: [] })],
    ['gives a list', () => []],
  ])('is told in the tab when it %s, and what was saved before stays', async (_how, fails) => {
    replacePlugins([decksWith({ View: viewThat(fails) })]);
    const t = await openTab();
    await t.press('Change');
    await settle(saveAllEditors);
    expect(t.data.get(id)).toBe('{"cards":["mine"]}');
    await t.press('Change');
    await settle(saveAllEditors);
    expect(t.host.textContent).toContain('Could not save this.');
    expect(t.data.get(id)).toBe('{"cards":["mine"]}');
    // Nor does the tutor go over what is only on screen.
    const answer = await t.toolAnswer('flashcards_add', { itemId: id, cards: ['ir'] });
    expect(answer).toMatchObject({ ok: false });
    expect(t.data.get(id)).toBe('{"cards":["mine"]}');
  });

  it('keeps the window only once, and not at all when its plugin is turned off', async () => {
    replacePlugins([decksWith({ View: viewThat(() => null) })]);
    const t = await openTab();
    await t.press('Change');
    await t.press('Change');
    const client = { ping: async () => undefined };
    expect(await saveBeforeClose(client, { without: 'flashcards' })).toBe(true);
    expect(await saveBeforeClose(client)).toBe(false);
    expect(await saveBeforeClose(client)).toBe(true);
  });
});

it('takes only data from what keeps the learner’s work', async () => {
  const carryOver = (async () => ({ cards: [] })) as never;
  replacePlugins([decksWith({ carryOver })]);
  const t = await openTab();
  await t.toolAnswer('flashcards_add', { itemId: id, cards: ['ir'] });
  await settle();
  await t.press('Add a card');
  await t.press('Undo Fairuz’s change');
  // As one that can't keep it.
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  expect(t.data.get(id)).toBe('{"cards":["ser","ir","Card 3"]}');
  await t.press('Undo anyway');
  expect(t.data.get(id)).toBe(SAVED);
  await settle(saveAllEditors);
  expect(t.data.get(id)).toBe(SAVED);
});

it('knows data from what only looks like it, also when it was made in a frame', () => {
  const frame = document.body.appendChild(document.createElement('iframe'));
  const { Object: ItsObject } = frame.contentWindow as unknown as { Object: ObjectConstructor };
  expect(isItemData(Object.assign(new ItsObject(), { cards: [] }))).toBe(true);
  for (const other of [[], new Map(), Promise.resolve({}), null, 'cards', undefined]) {
    expect(isItemData(other)).toBe(false);
  }
  frame.remove();
});

describe('what a part throws while it goes', () => {
  /** From the end of an effect: by then it has left the place that would have caught it. */
  const Leaves = () => {
    useEffect(
      () => () => {
        throw new Error('Not without me.');
      },
      [],
    );
    return <p>Here</p>;
  };

  it('starts what is around it again, without it', async () => {
    const t = await show([], null);
    // One after the other, as when tabs are closed.
    for (const next of ['One', 'Two', 'Three']) {
      await t.render(
        <StartsAgain resetKey="tab">
          <Leaves key={next} />
        </StartsAgain>,
      );
      expect(t.host.textContent).toBe('Here');
      await t.render(
        <StartsAgain resetKey="tab">
          <p>{next}</p>
        </StartsAgain>,
      );
      expect(t.host.textContent).toBe(next);
    }
  });

  it.each([
    ['at once', 0],
    ['a while after it started', 150],
  ])('does not go round in circles over what throws %s, each time', async (_when, ms) => {
    let times = 0;
    const Never = () => {
      const [isOver, setIsOver] = useState(ms === 0);
      useEffect(() => {
        const timer = setTimeout(() => setIsOver(true), ms);
        return () => clearTimeout(timer);
      }, []);
      if (!isOver) return <p>Not yet</p>;
      times++;
      throw new Error('Never.');
    };
    const page = (key: string, part: ReactNode) => (
      <Contained resetKey={key} instead={() => 'Something else'}>
        <StartsAgain resetKey={key}>{part}</StartsAgain>
      </Contained>
    );
    const t = await show([], page('tab', <Never />));
    await vi.waitFor(async () => {
      await settle();
      expect(t.host.textContent).toBe('Something else');
    });
    // React renders each more than once to be sure.
    expect(times).toBeLessThan(20);
    // Only that tab.
    await t.render(page('another', <p>Fine</p>));
    expect(t.host.textContent).toBe('Fine');
  });
});

describe('what a plugin says about its items', () => {
  const broken = () => {
    throw new Error('No idea.');
  };
  const kindWith = (kind: Partial<ItemKind>) => {
    replacePlugins([decksWith(kind)]);
    return allPlugins()[0]!.items!.deck!;
  };

  it('is said by the app when the plugin throws', () => {
    const kind = kindWith({ counted: broken, displayTitle: broken, isEmpty: broken });
    expect(kind.counted(2)).toBe('Decks: 2');
    expect(kind.displayTitle(deckItem())).toBe('Verbs');
    // It might not be, and what is empty is removed.
    expect(kind.isEmpty!({ cards: [] })).toBe(false);
  });

  it('is said by the app when the answer makes no sense', () => {
    const nothing = (() => undefined) as never;
    const kind = kindWith({ counted: nothing, displayTitle: nothing, isEmpty: nothing });
    expect(kind.counted(2)).toBe('Decks: 2');
    expect(kind.displayTitle(deckItem())).toBe('Verbs');
    expect(kind.isEmpty!({ cards: [] })).toBe(false);
  });

  it('is what the plugin says otherwise', () => {
    const kind = kindWith({ displayTitle: ({ title }) => `The ${title}` });
    expect(kind.counted(2)).toBe('2 decks');
    expect(kind.displayTitle(deckItem())).toBe('The Verbs');
    expect(kind.isEmpty!({ cards: [] })).toBe(true);
    expect(said).not.toHaveBeenCalled();
  });

  it('has an icon of the app when its own throws', async () => {
    const kind = kindWith({ icon: broken as ComponentType });
    const t = await show([], <kind.icon size={12} />);
    expect(t.host.querySelector('svg')!.getAttribute('width')).toBe('12');
  });

  it('does not keep the learner’s work from being saved', async () => {
    const toImage = vi.fn(broken);
    replacePlugins([decksWith({ toMarkdown: broken, toImage })]);
    const t = await openTab();
    await t.press('Add a card');
    await t.render(null);
    await settle();
    await vi.waitFor(() => expect(toImage).toHaveBeenCalled());
    expect(t.data.get(id)).toBe('{"cards":["ser","Card 2"]}');
    expect(t.updates.at(-1)).toMatchObject({ markdown: null });
    expect(t.updates.at(-1)).not.toHaveProperty('imageDrawingId');
  });
});

it('keeps the window when a page over all of it throws', async () => {
  const View = () => {
    if (isBroken) throw new Error('It broke.');
    return <p>All decks</p>;
  };
  replacePlugins([decksWith({}, { page: { View, icon: () => null, buttons: [] } })]);
  const t = await show(
    [],
    <PluginPageView pluginId="flashcards" />,
    {},
    { listProjects: async () => [] },
  );
  expect(t.host.textContent).toContain(STOPPED);
  isBroken = false;
  // The way back to the projects stays.
  expect(t.button('Projects')).toBeDefined();
  await t.press('Try again');
  expect(t.host.textContent).toContain('All decks');
  expect(t.host.textContent).not.toContain(STOPPED);
});

it('keeps the quiz when what draws an answer throws', async () => {
  const View = () => {
    if (isBroken) throw new Error('It broke.');
    return <p>A canvas</p>;
  };
  replacePlugins([{ ...decksWith({ View }), drawing: 'deck' }]);
  layNothingOut();
  const question = {
    id: 'q_1',
    kind: 'open_response',
    prompt: 'Draw a cell.',
    choices: [],
    hints: [],
    citations: [],
  } as unknown as AssessmentItem;
  const t = await show(
    [],
    <QuizQuestion
      item={question}
      number={1}
      answer={EMPTY_ANSWER}
      onChange={() => undefined}
      helps={false}
      onSaveDrawing={async () => 'd_1'}
    />,
  );
  await t.press('Sketch');
  const dialog = () => document.querySelector('[role="dialog"]')!.textContent;
  expect(dialog()).toContain(STOPPED);
  expect(t.host.textContent).toContain('Draw a cell.');
  isBroken = false;
  await t.press('Try again');
  expect(dialog()).toContain('A canvas');
});
