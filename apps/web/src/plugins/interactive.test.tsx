// @vitest-environment jsdom
import {
  PAGE_MAX_CHARS,
  PAGE_TITLE_MAX_CHARS,
  type PageTryResult,
  type PluginItem,
  serverMessage,
  type ShowPageInput,
  SkillDefinitionSchema,
  TRY_MAX_STEPS,
  type TryPageInput,
} from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import { beforeEach, describe, expect, it, vi, onTestFinished } from 'vite-plus/test';
import {
  describePage,
  keepWhatWasSaved,
  readPage,
} from '../../../../plugins/interactive/page-data.ts';
import type { StopReason } from '../../../../plugins/interactive/page-frame.tsx';
import { tryIt, withEdits } from '../../../../plugins/interactive/page-tools.ts';
import code from '../../../../plugins/interactive/plugin.tsx';
import { i18n } from '../i18n/i18n.ts';
import { RpcError } from '../lib/server-messages.ts';
import { saveAllEditors } from '../state/autosave.ts';
import { DEFAULT_APP_SETTINGS } from '../state/provider-selection.ts';
import { useStudyAids } from '../state/use-study-aids.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import { joined } from './added/join.tsx';
import { ItemStage } from './items/item-stage.tsx';
import { deckItem, setUpWindow, settle, show } from './testing/window.tsx';

/** What the page on screen can do, which in the app comes out of its locked frame. */
interface Shown {
  address: string;
  onSave: (saved: string | null) => void;
  onTried: (text: string) => void;
  onDone: () => void;
  onProblem: (text: string) => void;
  onEnter: () => void;
  onMoved: () => void;
  onStopped: (why: StopReason) => void;
}
let frame: Shown | null = null;

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({ navigate: () => Promise.resolve(), state: { location: { search: {} } } }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));
vi.mock('../../../../plugins/interactive/page-frame.tsx', () => ({
  PageFrame: (props: Shown) => {
    frame = props;
    return <p>The page at {props.address}</p>;
  },
}));

const json = OUR_PLUGINS.find(({ id }) => id === 'interactive')!;
const interactive = joined({ json, icons: {} }, code);
setUpWindow([interactive]);

const ID = 'pi_page00000001';
const item = (more: Partial<PluginItem> = {}) =>
  deckItem({ id: ID, pluginId: 'interactive', kind: 'page', title: 'Notice', ...more });
const page = (html: string, saved: unknown = null) =>
  JSON.stringify({
    page: html,
    text: 'Guess',
    about: null,
    saved: saved === null ? null : JSON.stringify(saved),
  });

const FINE: PageTryResult = {
  errors: [],
  stoppedAt: null,
  text: 'Guess',
  tried: null,
  saved: null,
  done: false,
  isTooWide: false,
  moved: [],
  picture: null,
};
const BROKEN = { ...FINE, errors: ['Uncaught ReferenceError: d3 is not defined (line 12)'] };

let results: Array<PageTryResult | null>;
let tries: TryPageInput[];
let shown: ShowPageInput[];
let stopped: string[];
beforeEach(() => {
  stopped = [];
  results = [];
  tries = [];
  shown = [];
  frame = null;
});

/** A window with one of them in it, open in its tab or not. */
async function open(saved: string | null, { isOpen = true, items = [item()] } = {}) {
  const t = await show(items, null, saved ? { [ID]: saved } : {}, {
    tryPage: async (input) => {
      tries.push(input);
      return results.length > 0 ? results.shift()! : FINE;
    },
    showPage: async (input) => `http://127.0.0.1:1/interactive/${shown.push(input)}/page`,
    listResources: async () => [],
    stopTryingPage: async (tryId) => {
      stopped.push(tryId);
    },
  });
  workbenchStore.setState({ composerReports: {}, itemsOnScreen: {} });
  if (isOpen) {
    await t.render(<ItemStage itemId={ID} onClose={() => undefined} />);
    // The first time it is loaded, which takes a while on a busy computer.
    for (let i = 0; i < 1000 && !frame; i++) await settle();
  }
  const call = async (tool: string, input: unknown) => {
    const answer = await t.toolAnswer(`interactive_${tool}`, input);
    return answer?.ok
      ? { ok: true as const, ...(JSON.parse(answer.text) as Record<string, unknown>) }
      : { ok: false as const, error: answer?.error ?? 'no answer' };
  };
  return {
    ...t,
    call,
    /** What is saved: its page, and what it remembers. */
    now: () => {
      const { page: html, saved: json } = JSON.parse(t.data.get(ID)!) as Record<string, string>;
      return [html, json && (JSON.parse(json) as unknown)];
    },
    /** The learner does something in the page, which it remembers. */
    use: async (value: unknown) => {
      Object.assign(navigator.userActivation, { isActive: true });
      await settle(() => {
        t.host.querySelector('p')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        frame!.onSave(JSON.stringify(value));
      });
    },
    /** Until this is what is saved, without the pause that comes before that. */
    saved: async (value: unknown) => {
      const isSaved = () => {
        const { saved: json } = JSON.parse(t.data.get(ID)!) as { saved: string | null };
        return json === (value === null ? null : JSON.stringify(value));
      };
      for (let i = 0; i < 400 && !isSaved(); i++) await settle(() => void saveAllEditors());
      expect(isSaved()).toBe(true);
      await settle();
    },
  };
}

describe('making one', () => {
  it('runs it out of sight, and gives it to the learner when nothing goes wrong', async () => {
    const t = await open(null, { isOpen: false });
    const about = { resourceId: 'book', page: 3, passage: ' counted from … given ' };
    const steps = JSON.stringify([{ do: 'click', on: 'Go' }]);
    const answer = await t.call('make', { title: 'A drill', page: '<p>one</p>', about, steps });
    expect(tries).toMatchObject([{ page: '<p>one</p>', steps: [{ do: 'click', on: 'Go' }] }]);
    expect(answer).toMatchObject({ ok: true, textOnPage: 'Guess' });
    expect(answer).toHaveProperty('itemId');
    expect(t.toolSaves).toHaveLength(1);
    const { target, content } = t.toolSaves[0]!;
    expect(target).toMatchObject({ to: 'new_item', kind: 'page', title: 'A drill' });
    expect(JSON.parse(content.data)).toEqual({
      page: '<p>one</p>',
      text: 'Guess',
      about: { fileId: 'book', page: 3, passage: 'counted from … given' },
      nextStep: null,
      takenSteps: [],
      saved: null,
    });
    expect(content.markdown).toContain('Guess');
  });

  it('tells the tutor what jumped, and after which step, before it is shown', async () => {
    const t = await open(null, { isOpen: false });
    const what = ['the drawing: 23 px lower, 23 px less tall'];
    results = [{ ...FINE, moved: [{ step: 2, what }] }];
    const steps = [
      { do: 'click', on: 'Yes' },
      { do: 'set', on: 'Days', value: '9' },
    ];
    const answer = await t.call('make', { title: 'A drill', page: '<p>one</p>', steps });
    expect(answer).toMatchObject({
      note: expect.stringContaining('things jumped'),
      moved: [{ afterStep: 2, did: steps[1], what }],
      aboutMoved: expect.stringContaining('.swap'),
    });
    // It runs, so the learner has it all the same.
    expect(t.toolSaves).toHaveLength(1);
  });

  it('keeps one that fails to the tutor until it is put right', async () => {
    const t = await open(null, { isOpen: false });
    results = [BROKEN];
    const first = await t.call('make', { title: 'A drill', page: '<script>d3</script>' });
    expect(first).toMatchObject({ ok: true, errors: BROKEN.errors });
    expect(t.toolSaves).toEqual([]);
    const { draftId } = first as { draftId?: string };
    expect(await t.call('read', { draftId })).toMatchObject({ page: '<script>d3</script>' });
    const edits = [{ find: 'd3', replace: '1' }];
    const second = await t.call('change', { draftId, edits });
    const { itemId } = second as { itemId?: string };
    expect(t.toolSaves[0]!.content.data).toContain('<script>1</script>');
    // It is no draft any more, and still found by that name.
    const now = await t.call('read', { draftId });
    expect(now).toMatchObject({ itemId, page: '<script>1</script>' });
    expect(now).not.toHaveProperty('draftId');
  });

  it('keeps what comes after it until that is changed, and tells the tutor', async () => {
    const t = await open(null, { isOpen: false, items: [] });
    const made = await t.call('make', { title: 'A drill', page: '<p>one</p>', nextStep: 'Ask' });
    const itemId = (made as unknown as { itemId: string }).itemId;
    const step = async () => ((await t.call('read', { itemId })) as { nextStep?: string }).nextStep;
    // It hears that a page never says when it is over, and not of one that does.
    expect(made).toMatchObject({ note: expect.stringContaining('never calls fairuz.done()') });
    for (const says of ['fairuz?.done()', 'const { tried, done } = fairuz; done()']) {
      const changed = await t.call('change', { itemId, page: `<script>${says}</script>` });
      expect(changed).not.toMatchObject({ note: expect.stringContaining('never calls') });
    }
    results = [{ ...FINE, done: true }];
    const reached = await t.call('change', { itemId, page: '<p>one</p>' });
    expect(reached).toMatchObject({ saidDone: true });
    expect(reached).not.toMatchObject({ note: expect.stringContaining('never calls') });
    expect(await step()).toBe('Ask');
    await t.call('change', { itemId, edits: [{ find: 'one', replace: 'two' }] });
    expect(await step()).toBe('Ask');
    await t.call('change', { itemId, nextStep: '' });
    expect(await step()).toBeUndefined();
  });

  it('gives it untried when there is no desktop app, and says so', async () => {
    const t = await open(null, { isOpen: false });
    results = [null];
    const answer = await t.call('make', { title: 'A drill', page: '<p>' });
    expect(answer).toMatchObject({ note: expect.stringContaining('could not be tried') });
    expect(t.toolSaves).toHaveLength(1);
  });

  it('keeps what a page says short', async () => {
    const t = await open(page('<p>one</p>'), { isOpen: false });
    const long = 'x'.repeat(50_000);
    results = [{ ...FINE, tried: long, saved: long, stoppedAt: { step: 1, reason: long } }];
    const answer = await t.call('try', { itemId: ID, steps: [{ do: 'click', on: 'Go' }] });
    expect(JSON.stringify(answer).length).toBeLessThan(5_000);
  });
});

describe('reading and trying one', () => {
  it('gives a long one in parts', async () => {
    const t = await open(page('x'.repeat(60_000) + 'end'), { isOpen: false });
    const first = (await t.call('read', { itemId: ID })) as { page?: string; goesOn?: string };
    expect(first.page).toHaveLength(60_000);
    expect(first.goesOn).toContain('from 60000');
    const rest = await t.call('read', { itemId: ID, from: 60_000 });
    expect(rest).toMatchObject({ page: 'end' });
    expect(rest).not.toHaveProperty('goesOn');
  });

  it('shows the tutor how it looks, with nothing saved', async () => {
    const saved: Blob[] = [];
    const t = await open(page('<p>one</p>'), { isOpen: false });
    results = [{ ...FINE, picture: btoa('PNG') }];
    const answered = await tryIt({ itemId: ID }, {
      projectId: 'p',
      signal: new AbortController().signal,
    } as never);
    if (answered.picture) saved.push(answered.picture);
    expect(await saved[0]!.text()).toBe('PNG');
    expect(t.toolSaves).toEqual([]);
  });
});

describe('a draft', () => {
  const taken = async () => {
    const t = await open(page('<p>theirs</p>'), { isOpen: false });
    const answer = await t.call('make', { title: 'Notice', page: '<p>new</p>' });
    return { ...t, ...(answer as { draftId?: string; note?: string }) };
  };

  it('keeps a page whose name is taken, before it is tried, and takes another', async () => {
    const t = await taken();
    expect(t.note).toContain('called "Notice" already');
    expect(tries).toEqual([]);
    expect(t.now()).toEqual(['<p>theirs</p>', null]);
    await t.call('change', { draftId: t.draftId, title: 'Notice, in days' });
    expect(t.toolSaves).toMatchObject([{ target: { title: 'Notice, in days' } }]);
    expect(t.now()).toEqual(['<p>theirs</p>', null]);
  });

  it('is not made under a name that only differs in its capitals', async () => {
    const t = await open(page('<p>theirs</p>'), { isOpen: false });
    const answer = await t.call('make', { title: ' notice', page: '<p>new</p>' });
    expect(answer).toMatchObject({ draftId: expect.stringContaining('draft_') });
    expect(tries).toEqual([]);
  });

  it('is not made under a name the learner sees for another one, and is not lost', async () => {
    const theirs = item({ title: 'Activity' });
    const t = await open(page('<p>theirs</p>'), { isOpen: false, items: [theirs] });
    i18n.activate('fr');
    try {
      const made = await t.call('make', { title: 'activité', page: '<p>new</p>' });
      expect(made).toMatchObject({ note: expect.stringContaining('another `title`') });
      expect(t.toolSaves).toEqual([]);
      const { draftId } = made as { draftId?: string };
      expect(await t.call('read', { draftId })).toMatchObject({ page: '<p>new</p>' });
      await t.call('change', { draftId, title: 'Autre' });
      expect(t.toolSaves).toMatchObject([{ target: { title: 'Autre' } }]);
      expect(t.now()).toEqual(['<p>theirs</p>', null]);
    } finally {
      i18n.activate('en');
    }
  });

  it('is what it became for a second change that was sent at the same time', async () => {
    const t = await open(page('<p>one</p>'), { isOpen: false });
    results = [BROKEN];
    const failed = await t.call('change', { itemId: ID, page: '<p>a b</p>' });
    const { draftId } = failed as { draftId?: string };
    // One goes by the draft, and the other by the item it is to change.
    for (const [second, [a, b]] of [
      [{ draftId }, ['a', 'b']],
      [{ itemId: ID }, ['A', 'B']],
    ] as const) {
      const change = (which: object, find: string) =>
        t.useTool('interactive_change', { ...which, edits: [{ find, replace: `${find}${find}` }] });
      let calls: string[] = [];
      await settle(() => {
        calls = [change({ draftId }, a), change(second, b)];
      });
      for (let i = 0; i < 400 && !calls.every((id) => t.answers.has(id)); i++) await settle();
      for (const id of calls) {
        const { text } = t.answers.get(id) as { text: string };
        expect(JSON.parse(text)).toMatchObject({ itemId: ID });
      }
      if (a === 'a') {
        expect(t.now()[0]).toBe('<p>aa bb</p>');
        await t.call('change', { itemId: ID, page: '<p>A B</p>' });
      }
    }
    expect(t.now()[0]).toBe('<p>AA BB</p>');
  });

  it('is what the second of two becomes that are made under one name at once', async () => {
    const t = await open(null, { isOpen: false });
    let calls: string[] = [];
    await settle(() => {
      calls = ['<p>one</p>', '<p>two</p>'].map((html) =>
        t.useTool('interactive_make', { title: 'A drill', page: html }),
      );
    });
    for (let i = 0; i < 400 && !calls.every((id) => t.answers.has(id)); i++) await settle();
    // Neither was there when the other was looked for, so both were tried.
    expect(tries).toHaveLength(2);
    expect(t.toolSaves).toHaveLength(1);
    const answers = calls.map((id) => JSON.parse((t.answers.get(id) as { text: string }).text));
    expect(answers[0]).toHaveProperty('itemId');
    expect(answers[1]).toMatchObject({ note: expect.stringContaining('another `title`') });
    const { draftId } = answers[1] as { draftId?: string };
    expect(await t.call('read', { draftId })).toMatchObject({ page: '<p>two</p>' });
  });

  it('is of one project, like what the learner has', async () => {
    const t = await taken();
    const signal = new AbortController().signal;
    const elsewhere = { projectId: 'q', signal } as never;
    await expect(tryIt({ draftId: t.draftId }, elsewhere)).rejects.toThrow('no such draft');
    await expect(tryIt({ itemId: ID }, elsewhere)).rejects.toThrow('in this project');
  });

  it('says what became of it before anything that could be cut off', async () => {
    const t = await open(null, { isOpen: false });
    results = [{ ...BROKEN, errors: Array.from({ length: 8 }, (_, i) => `${i}`.repeat(400)) }];
    await t.call('make', { title: 'A drill', page: '<p>' });
    const text = [...t.answers.values()].at(-1) as { text: string };
    expect(text.text.indexOf('has nothing of it yet')).toBeLessThan(200);
  });
});

describe('what the learner did in it', () => {
  it('stays when the tutor changes the page, and through Undo and Redo', async () => {
    const t = await open(page('<p>one</p>', { level: 3 }));
    expect(shown.at(-1)).toMatchObject({ page: '<p>one</p>', saved: '{"level":3}' });
    await t.call('change', { itemId: ID, edits: [{ find: 'one', replace: 'two' }] });
    expect(t.now()).toEqual(['<p>two</p>', { level: 3 }]);
    expect(shown.at(-1)).toMatchObject({ page: '<p>two</p>', saved: '{"level":3}' });

    await t.use({ level: 4 });
    await t.saved({ level: 4 });
    expect(t.now()).toEqual(['<p>two</p>', { level: 4 }]);
    await t.press('Undo Fairuz’s change');
    expect(t.now()).toEqual(['<p>one</p>', { level: 4 }]);
    expect(shown.at(-1)).toMatchObject({ page: '<p>one</p>', saved: '{"level":4}' });

    await t.use({ level: 5 });
    await t.saved({ level: 5 });
    await t.press('Redo Fairuz’s change');
    expect(t.now()).toEqual(['<p>two</p>', { level: 5 }]);
  });

  it('is left with the page from before the last reply, however often the tutor changed it', async () => {
    const t = await open(page('<p>one</p>', { level: 1 }));
    await t.call('change', { itemId: ID, page: '<p>two</p>' });
    t.startNextReply();
    await t.call('change', { itemId: ID, page: '<p>three</p>' });
    await t.call('change', { itemId: ID, page: '<p>four</p>' });
    await t.press('Undo Fairuz’s change');
    expect(t.now()).toEqual(['<p>two</p>', { level: 1 }]);
  });

  it('stays when they go on between two changes of one reply', async () => {
    const t = await open(page('<p>one</p>', { level: 1 }));
    await t.call('change', { itemId: ID, page: '<p>two</p>' });
    await t.use({ level: 2 });
    await t.saved({ level: 2 });
    await t.call('change', { itemId: ID, page: '<p>three</p>' });
    expect(t.now()).toEqual(['<p>three</p>', { level: 2 }]);
    await t.press('Undo Fairuz’s change');
    expect(t.now()[1]).toEqual({ level: 2 });
  });

  it('goes along when the tutor changes the page before it was saved', async () => {
    const t = await open(page('<p>one</p>', { level: 1 }));
    await t.use({ level: 2 });
    // At once, long before the pause after which it would be saved.
    await t.call('change', { itemId: ID, page: '<p>two</p>' });
    await t.saved({ level: 2 });
    expect(t.now()).toEqual(['<p>two</p>', { level: 2 }]);
  });

  it('stays, with the page they have, when the new one fails', async () => {
    const t = await open(page('<p>one</p>', { level: 1 }));
    await t.use({ level: 2 });
    results = [BROKEN];
    const answer = await t.call('change', { itemId: ID, page: '<p>two(</p>' });
    expect(answer).toMatchObject({ note: expect.stringContaining('still has it as it was') });
    await t.saved({ level: 2 });
    expect(t.now()).toEqual(['<p>one</p>', { level: 2 }]);
    // And when it is put right after that.
    await t.use({ level: 3 });
    await t.saved({ level: 3 });
    const { draftId } = answer as { draftId?: string };
    await t.call('change', { draftId, edits: [{ find: '(', replace: '' }] });
    expect(t.now()).toEqual(['<p>two</p>', { level: 3 }]);
  });

  it('has no second page tried for a reply that was stopped during the first', async () => {
    const t = await open(page('<p>one</p>'), { isOpen: false });
    const { promise, resolve } = Promise.withResolvers<void>();
    t.makeTrouble((when, name) =>
      when === 'answer' && name === 'tryPage' ? promise : Promise.resolve(),
    );
    const calls: string[] = [];
    await settle(() => {
      for (const html of ['<p>two</p>', '<p>three</p>']) {
        calls.push(t.useTool('interactive_change', { itemId: ID, page: html }));
      }
    });
    for (const id of calls) t.stopTool(id);
    await settle(resolve);
    for (let i = 0; i < 10; i++) await settle();
    expect(tries).toHaveLength(1);
    expect(t.now()[0]).toBe('<p>one</p>');
  });

  it('stays when the reply was stopped while the new page was tried', async () => {
    const t = await open(page('<p>one</p>', { level: 1 }));
    const { promise, resolve } = Promise.withResolvers<void>();
    t.makeTrouble((when, name) =>
      when === 'answer' && name === 'tryPage' ? promise : Promise.resolve(),
    );
    let callId = '';
    await settle(() => {
      callId = t.useTool('interactive_change', { itemId: ID, page: '<p>two</p>' });
    });
    t.stopTool(callId);
    await settle();
    // The window it is tried in is free for the next one.
    expect(stopped).toEqual([tries[0]!.tryId]);
    await settle(resolve);
    await settle();
    expect(t.now()).toEqual(['<p>one</p>', { level: 1 }]);
  });

  it('is forgotten only when they say so', async () => {
    const t = await open(page('<p>one</p>', { level: 3 }));
    expect(readPage(JSON.parse(t.data.get(ID)!))?.saved).toBe('{"level":3}');
    await t.press('Start again');
    await settle(() => {
      const [, forget] = document.querySelectorAll<HTMLElement>('[role="menuitem"]');
      forget!.click();
    });
    await t.saved(null);
    expect(t.now()).toEqual(['<p>one</p>', null]);
    expect(shown.at(-1)).toMatchObject({ saved: null });
  });
});

describe('what the page saves', () => {
  // That it is saved in between as well is up to core (`autosave.test.ts`).
  it('is what it said last, however often it says something', async () => {
    const t = await open(page('<p>one</p>'));
    await t.use(0);
    for (let i = 1; i <= 30; i++) await settle(() => frame!.onSave(String(i)));
    await t.saved(30);
  });

  it('is saved when the tab closes just after core has saved', async () => {
    const t = await open(page('<p>one</p>'));
    await t.use({ level: 1 });
    await t.saved({ level: 1 });
    await settle(() => frame!.onSave('{"level":2}'));
    await t.render(null);
    await t.saved({ level: 2 });
  });

  it('is saved when the tab closes right after it', async () => {
    const t = await open(page('<p>one</p>'));
    await t.use({ level: 1 });
    await t.use({ level: 2 });
    await t.render(null);
    await t.saved({ level: 2 });
  });

  it('is there when its tab is moved, which starts the page again', async () => {
    const t = await open(page('<p>one</p>', { level: 3 }));
    await t.use({ level: 4 });
    const before = frame!.address;
    await settle(() => frame!.onMoved());
    await settle();
    expect(shown.at(-1)).toMatchObject({ saved: '{"level":4}' });
    expect(frame!.address).not.toBe(before);
    expect(t.host.textContent).not.toContain('stopped working');
    await t.saved({ level: 4 });
  });

  it('is not kept from a start that the learner had forgotten', async () => {
    const t = await open(page('<p>one</p>', { level: 3 }));
    const old = frame!;
    await t.press('Start again');
    await settle(() => {
      const [, forget] = document.querySelectorAll<HTMLElement>('[role="menuitem"]');
      forget!.click();
      // The page says one thing more while it goes.
      old.onSave('{"level":4}');
    });
    await settle(() => old.onSave('{"level":5}'));
    await t.saved(null);
    expect(shown.at(-1)).toMatchObject({ saved: null });
  });

  it('is not told to the tutor either once the learner had it forgotten', async () => {
    const t = await open(page('<p>one</p>', { level: 3 }));
    const old = frame!;
    const waiting = () => Object.values(workbenchStore.getState().composerReports).flat();
    await settle(() => old.onTried('Guessed 14.'));
    expect(waiting()).toHaveLength(1);
    await t.press('Start again');
    await settle(() => {
      const [, forget] = document.querySelectorAll<HTMLElement>('[role="menuitem"]');
      forget!.click();
      old.onTried('One thing more');
    });
    expect(waiting()).toEqual([]);
  });
});

describe('what the page tells', () => {
  it('goes to the tutor with Discuss, and waits for the next message no longer', async () => {
    const sent: { content: string; reports?: { about: string; text: string }[] }[] = [];
    const t = await open(page('<p>one</p>'));
    Object.assign(workbenchStore.getState().rpcClient!, {
      sendMessage: async (input: (typeof sent)[number]) => {
        sent.push(input);
        return { turnId: 'turn_1', userMessage: { id: 'm', captureIds: [] } };
      },
      getThread: async () => ({ messages: [], queuedCaptureIds: [] }),
    });
    workbenchStore.setState({ lastActiveThreadId: 'thr_1' });
    onTestFinished(() => workbenchStore.setState({ lastActiveThreadId: null }));
    const waiting = () => Object.values(workbenchStore.getState().composerReports).flat();
    expect(t.button('Discuss')!.dataset.variant).toBe('ghost');
    await settle(() => frame!.onTried('Guessed 14, it was 16.'));
    // Now there is something to talk about.
    expect(t.button('Discuss')!.dataset.variant).toBe('primary');
    expect(waiting()).toHaveLength(1);
    await t.press('Discuss');
    await settle();
    expect(sent).toMatchObject([
      {
        content: expect.stringContaining('Let’s talk about “'),
        reports: [{ about: 'happened', text: 'Guessed 14, it was 16.' }],
      },
    ]);
    expect(waiting()).toEqual([]);

    // At once, or what they write meanwhile would bring it too. It waits again when it can't be sent.
    let arrive = () => {};
    Object.assign(workbenchStore.getState().rpcClient!, {
      sendMessage: () =>
        new Promise((_, fail) => {
          arrive = () => fail(new Error('No connection'));
        }),
    });
    await settle(() => frame!.onTried('Guessed 18.'));
    await t.press('Discuss');
    await settle();
    expect(waiting()).toEqual([]);
    await t.render(null);
    await settle(() => arrive());
    await settle();
    expect(waiting()).toMatchObject([{ about: 'happened', text: 'Guessed 18.' }]);
  });

  it('goes back with Done when Fairuz planned what comes next, and not in the learner’s name', async () => {
    const sent: { content: string; reports?: { about: string; text: string }[] }[] = [];
    const planned = { ...(JSON.parse(page('<p>one</p>')) as object), nextStep: 'Ask them why' };
    const t = await open(JSON.stringify(planned));
    Object.assign(workbenchStore.getState().rpcClient!, {
      sendMessage: async (input: (typeof sent)[number]) => {
        sent.push(input);
        return { turnId: 'turn_1', userMessage: { id: 'm', captureIds: [] } };
      },
      getThread: async () => ({ messages: [], queuedCaptureIds: [] }),
    });
    workbenchStore.setState({ lastActiveThreadId: 'thr_1' });
    onTestFinished(() => workbenchStore.setState({ lastActiveThreadId: null }));
    expect(t.button('Discuss')).toBeFalsy();
    await settle(() => frame!.onTried('Guessed 14, it was 16.'));
    expect(t.button('Done')!.dataset.variant).toBe('primary');
    await t.press('Done');
    await settle();
    // Nothing new to be done with.
    expect(t.button('Done')!.dataset.variant).toBe('ghost');
    // The step itself is not sent: everything that goes along is something the learner can see.
    expect(sent).toMatchObject([
      { content: '', reports: [{ about: 'finished', text: 'Guessed 14, it was 16.' }] },
    ]);
    expect(JSON.stringify(sent)).not.toContain('Ask them why');
  });

  it('goes on by itself when they first come to the end, in the chat that made it', async () => {
    const sent: { threadId: string; content: string; reports?: object[] }[] = [];
    let fails = true;
    const plan = (nextStep: string, ...takenSteps: string[]) =>
      JSON.stringify({ ...(JSON.parse(page('<p>one</p>')) as object), nextStep, takenSteps });
    const made = [item({ madeInThreadId: 'thr_made' })];
    const connect = () =>
      Object.assign(workbenchStore.getState().rpcClient!, {
        sendMessage: async (input: (typeof sent)[number]) => {
          if (fails) throw new Error('No connection');
          sent.push(input);
          return { turnId: 'turn_1', userMessage: { id: 'm', captureIds: [] } };
        },
        getThread: async (id: string) => ({ thread: { id }, messages: [], queuedCaptureIds: [] }),
      });
    workbenchStore.setState({ lastActiveThreadId: 'thr_other' });
    onTestFinished(() => workbenchStore.setState({ lastActiveThreadId: null }));
    const taken = (t: { data: { get: (id: string) => string | undefined } }) =>
      (JSON.parse(t.data.get(ID)!) as { takenSteps?: string[] }).takenSteps?.at(-1) ?? null;
    const end = async (how: string) => {
      await settle(() => {
        frame!.onTried(how);
        frame!.onDone();
      });
      for (let i = 0; i < 5; i++) await settle();
    };

    const t = await open(plan('Ask why'), { items: made });
    connect();
    // What a page says before they did anything in it is not their doing.
    await end('nothing yet');
    expect(sent).toEqual([]);

    // One that could not be sent is theirs to bring with Done.
    await settle(() => frame!.onEnter());
    await end('four of five');
    expect(sent).toEqual([]);
    expect(t.button('Done')!.dataset.variant).toBe('primary');
    expect(taken(t)).toBeNull();
    fails = false;
    await t.press('Done');
    for (let i = 0; i < 5; i++) await settle();
    expect(sent).toMatchObject([
      { threadId: 'thr_made', content: '', reports: [{ about: 'finished', text: 'four of five' }] },
    ]);

    // Another time through it waits for their next message.
    await t.press('Start again');
    await settle(() => frame!.onEnter());
    await end('all five');
    expect(sent).toHaveLength(1);
    expect(t.button('Done')!.dataset.variant).toBe('primary');

    // Opened anew it is still not the first time, unless something else is planned by now.
    await t.render(null);
    for (const [data, count] of [
      [plan('Ask why', 'Ask why'), 1],
      [plan('Go on to bases', 'Ask why'), 2],
      // As after Undo of what the tutor changed.
      [plan('Ask why', 'Ask why', 'Go on to bases'), 2],
    ] as const) {
      frame = null;
      const again = await open(data, { items: made });
      connect();
      Object.assign(navigator.userActivation, { isActive: true });
      await settle(() => {
        again.host.querySelector('p')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        frame!.onEnter();
      });
      await end('once more');
      expect(sent).toHaveLength(count);
      // Saved, so that it is known the next time.
      const last = count === 2 ? 'Go on to bases' : 'Ask why';
      for (let i = 0; i < 400 && taken(again) !== last; i++) {
        await settle(() => void saveAllEditors());
      }
      expect(taken(again)).toBe(last);
      await again.render(null);
    }
  });

  it('goes on by itself another time when it could not be told, and to the chat at hand when its own is gone', async () => {
    const sent: { threadId: string }[] = [];
    let fails = true;
    const planned = { ...(JSON.parse(page('<p>one</p>')) as object), nextStep: 'Ask why' };
    const t = await open(JSON.stringify(planned), {
      items: [item({ madeInThreadId: 'thr_gone' })],
    });
    Object.assign(workbenchStore.getState().rpcClient!, {
      sendMessage: async (input: (typeof sent)[number]) => {
        if (fails) throw new Error('No connection');
        sent.push(input);
        return { turnId: 'turn_1', userMessage: { id: 'm', captureIds: [] } };
      },
      getThread: async (id: string) => {
        if (id === 'thr_gone') {
          throw new RpcError(serverMessage('chat_not_found', {}, 'Thread not found'));
        }
        return { thread: { id }, messages: [], queuedCaptureIds: [] };
      },
    });
    workbenchStore.setState({ lastActiveThreadId: 'thr_other', globalError: null });
    onTestFinished(() => workbenchStore.setState({ lastActiveThreadId: null }));
    const end = async () => {
      await settle(() => frame!.onEnter());
      // As often as it likes: it counts once for each start.
      await settle(() => {
        frame!.onTried('All of it');
        for (let i = 0; i < 3; i++) frame!.onDone();
      });
      for (let i = 0; i < 5; i++) await settle();
    };
    await end();
    expect(sent).toEqual([]);
    fails = false;
    await settle(() => frame!.onDone());
    expect(sent).toEqual([]);
    await t.press('Start again');
    await end();
    expect(sent.map(({ threadId }) => threadId)).toEqual(['thr_other']);
    // That its own chat is gone is no error of theirs.
    expect(workbenchStore.getState().globalError).toBeNull();
  });

  it('counts Done as going on only once Fairuz was told, and brings no second reply meanwhile', async () => {
    const answers: (() => void)[] = [];
    let fails = true;
    const planned = { ...(JSON.parse(page('<p>one</p>')) as object), nextStep: 'Ask why' };
    const t = await open(JSON.stringify(planned), {
      items: [item({ madeInThreadId: 'thr_made' })],
    });
    const sent = vi.fn(async (input: { threadId: string }) => {
      if (fails) throw new Error('No connection');
      await new Promise<void>((resolve) => answers.push(resolve));
      return { turnId: 'turn_1', userMessage: { id: input.threadId, captureIds: [] } };
    });
    Object.assign(workbenchStore.getState().rpcClient!, {
      sendMessage: sent,
      // It could not be looked up, which does not make another chat the right one.
      getThread: async () => Promise.reject(new Error('No answer in time')),
    });
    workbenchStore.setState({ lastActiveThreadId: 'thr_other', globalError: null });
    onTestFinished(() => workbenchStore.setState({ lastActiveThreadId: null }));
    const wait = async () => {
      for (let i = 0; i < 5; i++) await settle();
    };
    const taken = () => (JSON.parse(t.data.get(ID)!) as { takenSteps?: string[] }).takenSteps ?? [];
    await settle(() => frame!.onEnter());
    await t.use('two of five');

    await t.press('Done');
    await wait();
    expect(sent).toHaveBeenCalledTimes(1);
    await t.use('three of five');
    await t.saved('three of five');
    expect(taken()).toEqual([]);

    // The next one gets through, and they come to the end while it is on its way.
    fails = false;
    await t.press('Done');
    await settle(() => {
      frame!.onTried('All five');
      frame!.onDone();
    });
    await wait();
    expect(sent.mock.calls.map(([{ threadId }]) => threadId)).toEqual(['thr_made', 'thr_made']);
    expect(workbenchStore.getState().queuedMessages).toEqual({});
    await settle(() => answers.forEach((answer) => answer()));
    for (let i = 0; i < 400 && taken().length === 0; i++) {
      await settle(() => void saveAllEditors());
    }
    expect(taken()).toEqual(['Ask why']);
  });

  it('knows that it went on by itself also when it was closed meanwhile', async () => {
    let answer = () => {};
    const planned = { ...(JSON.parse(page('<p>one</p>')) as object), nextStep: 'Ask why' };
    const t = await open(JSON.stringify(planned), { items: [item()] });
    Object.assign(workbenchStore.getState().rpcClient!, {
      sendMessage: () =>
        new Promise((resolve) => {
          answer = () => resolve({ turnId: 'turn_1', userMessage: { id: 'm', captureIds: [] } });
        }),
      getThread: async (id: string) => ({ thread: { id }, messages: [], queuedCaptureIds: [] }),
    });
    workbenchStore.setState({ lastActiveThreadId: 'thr_other' });
    onTestFinished(() => workbenchStore.setState({ lastActiveThreadId: null }));
    const now = () => JSON.parse(t.data.get(ID)!) as { takenSteps?: string[]; saved?: string };
    await settle(() => frame!.onEnter());
    await t.use('at the end');
    await settle(() => frame!.onDone());
    for (let i = 0; i < 5; i++) await settle();
    await t.render(null);
    expect(now().takenSteps ?? []).toEqual([]);
    await settle(() => answer());
    for (let i = 0; i < 400 && !now().takenSteps?.length; i++) await settle();
    // With what they did in it just before.
    expect(now()).toMatchObject({ takenSteps: ['Ask why'], saved: '"at the end"' });
  });

  it('waits for the next message, and what goes wrong is told for as long as it is so', async () => {
    const t = await open(page('<p>one</p>'));
    const reports = () => Object.values(workbenchStore.getState().composerReports).flat();
    const onScreen = () => workbenchStore.getState().itemsOnScreen[ID]?.text;
    await settle(() => frame!.onTried('Guessed 14, it was 16.'));
    expect(reports()).toMatchObject([{ about: 'happened', text: 'Guessed 14, it was 16.' }]);

    await settle(() => frame!.onProblem('Uncaught TypeError'));
    await settle(() => frame!.onProblem('and what came of that'));
    expect(onScreen()).toBe('Something is wrong in it: Uncaught TypeError');
    await t.press('Start again');
    expect(onScreen()).toBeUndefined();

    await settle(() => frame!.onStopped('silent'));
    expect(t.host.textContent).toContain('This stopped working, so it was closed.');
    expect(onScreen()).toContain('It stopped responding.');
  });
});

it('comes to the front when the learner goes into its page', async () => {
  const t = await open(page('<p>one</p>'));
  await settle(() => frame!.onEnter());
  await settle();
  expect(t.went).toMatchObject([{ to: '/item' }]);
});

it('leads back to the page of a file that it explains', async () => {
  const at = { firstWords: 'counted from', lastWords: 'it is given' };
  const signs = [{ id: 'about', resourceId: 'book', pageNum: 3, at }];
  const t = await open(page('<p>'), { isOpen: false, items: [item({ signs })] });
  Object.assign(workbenchStore.getState().rpcClient!, {
    listProjects: async () => [{ id: 'p' }],
    listResources: async () => [{ id: 'book', projectId: 'p', title: 'Contracts', kind: 'pdf' }],
  });
  await t.render(<ItemStage itemId={ID} onClose={() => undefined} />);
  await t.press('Contracts, p. 3');
  expect(t.went).toHaveLength(1);
});

it.each([
  [{}, 'interactive/make'],
  [{ interactive: false }, ''],
])('is offered among the study aids with the plugin switched %o: “%s”', async (plugins, ids) => {
  const [name, { label, message, description }] = Object.entries(json.aids)[0]!;
  const skill = SkillDefinitionSchema.parse({
    frontmatter: {
      id: `${json.id}/${name}`,
      name: label.en,
      message: message.en,
      description,
      primitive: 'thread',
      schemaVersion: 1,
    },
    pack: 'plugins',
    body: '',
    filePath: 'x.md',
    updatedAt: '2026-12-25T00:00:00.000Z',
    plugin: {
      id: json.id,
      kind: 'page',
      tools: [],
      onPassage: false,
      onFirstPages: false,
      recipeOnly: false,
    },
  });
  const Aids = () => <p>{useStudyAids().all.map((aid) => aid.skillId)}</p>;
  const t = await show(
    [],
    <Aids />,
    {},
    {
      listSkills: async () => ({ skills: [skill], warnings: [] }),
      listResources: async () => [],
      getSettings: async () => ({ ...DEFAULT_APP_SETTINGS, plugins }),
    },
  );
  for (let i = 0; i < 20; i++) await settle();
  expect(t.host.textContent).toBe(ids);
});

it('tells the tutor the limits that the tools keep to', () => {
  const inputOf = (tool: string) =>
    json.tools.find(({ name }) => name === tool)!.input.properties as Record<string, object>;
  const { title, page: html } = inputOf('interactive_make');
  expect(title).toMatchObject({ maxLength: PAGE_TITLE_MAX_CHARS });
  expect(html).toMatchObject({ maxLength: PAGE_MAX_CHARS });
  for (const tool of ['make', 'change', 'try']) {
    expect(inputOf(`interactive_${tool}`).steps).toMatchObject({ maxItems: TRY_MAX_STEPS });
  }
});

it('is never called an app where the tutor or the learner could take the word over', () => {
  expect(JSON.stringify(json).match(/\bapp(?:s|lications?)?\b|تطبيق/gi)).toEqual(['app']);
  expect(json.instructions).toContain('never as an app');
});

it('is only what is written on it in search and in an export', () => {
  const data = JSON.parse(page('<script>secret()</script>', { level: 3 })) as object;
  expect(describePage(data as never)).toBe('Guess');
  expect(describePage({})).toBe('');
  expect(keepWhatWasSaved(data as never, null, null)).toBeNull();
});

it('replaces pieces that are there once, all of them or none', () => {
  const html = '<b>one</b><b>two</b>';
  expect(withEdits(html, [{ find: 'one', replace: '$&' }])).toBe('<b>$&</b><b>two</b>');
  expect(() => withEdits(html, [{ find: 'three', replace: '' }])).toThrow('is not in the page');
  expect(() =>
    withEdits(html, [
      { find: 'one', replace: '1' },
      { find: '<b>', replace: '' },
    ]),
  ).toThrow('Edit 2');
});
