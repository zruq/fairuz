// @vitest-environment jsdom
import { NOTE_CHANGES_MAX } from '@fairuz/contracts';
import { undoDepth } from '@tiptap/pm/history';
import type { Transaction } from '@tiptap/pm/state';
import type { Editor, JSONContent } from '@tiptap/react';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { noteChanges } from '../../../server/src/tools/note-tools.ts';
import { noteForTutor } from '../../../server/src/tools/plugin-item-tools.ts';
import { randomFrom } from '../plugins/testing/random.ts';
import { layNothingOut } from '../plugins/testing/window.tsx';
import { type Kind, SlowServer } from '../testing/slow-server.ts';
import type { openWindow, Place } from '../testing/typing-window.tsx';

/**
 * Whether anything a learner writes can get lost where the tutor changes the same note, with
 * `typing-at-random.test.ts` for all else. They write, press Ctrl+Z, redo and Undo, and go from the
 * reader to the tab and back, while a slow server refuses things and the app closes or crashes.
 *
 * What has to be true:
 * - Each word of theirs is in the note, or in one of its versions from before (**Before Fairuz changed
 *   it…**), whatever was undone or kept since. Only what they took out themselves may be in neither.
 * - At the end they press Undo for as long as there is anything to undo. Then every word is in the note
 *   itself, but for what they kept as it was changed.
 *
 * By hand: `SEED=7` for one, `SEEDS=60` for so many of each kind, which take about a minute and a half.
 */
const { SEED, SEEDS } = process.env;
const STEPS = 50;

const { search } = vi.hoisted(() => {
  // Before React is loaded: by the same clock it draws in the same order each time.
  vi.useFakeTimers({ now: new Date('2026-12-27T09:00:00Z') });
  return { search: { projectId: '' } };
});

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (from: object) => unknown }) => select(search),
}));

layNothingOut();
vi.spyOn(console, 'warn').mockImplementation(() => undefined);
afterAll(() => void vi.useRealTimers());

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** `w1` is of the learner, `t1` of the tutor. */
const wordsIn = (text: string): string[] => text.match(/[wt]\d+[abc]*/g) ?? [];

const paragraph = (words: string): JSONContent => ({
  type: 'paragraph',
  content: [{ type: 'text', text: words }],
});
const row = (type: string, ...cells: string[]): JSONContent => ({
  type: 'tableRow',
  content: cells.map((words) => ({ type, content: [paragraph(words)] })),
});
const listItem = (...content: JSONContent[]): JSONContent => ({ type: 'listItem', content });
const box = (checked: boolean, words: string): JSONContent => ({
  type: 'taskItem',
  attrs: { checked },
  content: [paragraph(words)],
});
/** With `w1` to `w17`. */
const NOTE: JSONContent[] = [
  { ...paragraph('w1 w2'), type: 'heading', attrs: { level: 2 } },
  paragraph('w3 w4 w5'),
  {
    type: 'bulletList',
    content: [
      listItem(paragraph('w6')),
      listItem(paragraph('w7 w8'), { type: 'bulletList', content: [listItem(paragraph('w9'))] }),
    ],
  },
  { type: 'taskList', content: [box(true, 'w10'), box(false, 'w11 w12')] },
  {
    type: 'table',
    content: [row('tableHeader', 'w13', 'w14'), row('tableCell', 'w15', 'w16')],
  },
  paragraph('w17'),
];

/** What was done, when something is lost by it. Null when all is there. */
async function session(kind: Kind, seed: number): Promise<string | null> {
  const r = randomFrom(seed);
  const pick = <T>(all: readonly T[]): T => all[r(all.length)]!;
  const server = new SlowServer();
  const written = server.makeNew(kind);
  search.projectId = written.projectId;
  const places: readonly Place[] = kind === 'note' ? ['tab'] : ['tab', 'reader'];

  let window!: ReturnType<typeof openWindow>;
  const steps: string[] = [];
  let [words, turn] = [0, 0];
  const theirs = new Set<string>();
  /** They took it out themselves, or the window was gone before it was saved. */
  const mayBeGone = new Set<string>();
  /** They kept a change that had taken it out. */
  const givenUp = new Set<string>();
  /** Undo could not be sure, and showed the version from before. */
  let wasLeft = false;
  /** The editor, and whether each step that Ctrl+Z can take back is of their own typing. */
  let followed: Editor | null = null;
  let isOwn: boolean[] = [];

  const open = async () => {
    vi.stubGlobal('WebSocket', server.openPage());
    vi.resetModules();
    const { openWindow: openIt } = await import('../testing/typing-window.tsx');
    window = openIt(written, {
      canShow: true,
      getBootstrap: () => server.bootstrap,
      reload: () => undefined,
    });
    await pass(50);
    // The first words on a passage are written beside the file: they make the note.
    window.show([server.noteIn(written.projectId) ? pick(places) : places.at(-1)!]);
    await pass(100);
  };
  const editor = () => {
    const found = window.host.querySelector('.fairuz-note-editor');
    return (found as { editor?: Editor } | null)?.editor ?? null;
  };
  const screen = () => wordsIn(editor()?.getText({ blockSeparator: ' ' }) ?? '');
  const undoButton = () => {
    const lines = [...window.host.querySelectorAll<HTMLElement>('[role="status"]')];
    const line = lines.find((one) => one.textContent!.includes('Changed by Fairuz'));
    return [...(line?.querySelectorAll('button') ?? [])].find((one) => one.textContent === 'Undo');
  };
  /** Not a copy of it from before, which can be made later. */
  let own: ReturnType<SlowServer['noteIn']> = null;
  const note = () => (own ??= server.noteIn(written.projectId))!;
  const saved = () => server.db.getNotePageDetail(note().id)!;
  const well = () => {
    server.busyMs = () => 1;
    server.refuses = () => false;
  };
  const follow = () => {
    const on = editor();
    if (!on || on === followed) return;
    [followed, isOwn] = [on, []];
    on.on('transaction', ({ transaction }: { transaction: Transaction }) => {
      const told = Object.keys((transaction as unknown as { meta: object }).meta);
      const isOf = (name: string) => told.some((one) => one.startsWith(name));
      if (!transaction.docChanged || isOf('history$')) return;
      isOwn[undoDepth(on.state)] = !isOf('tutorChanges$') && !isOf('fairuzByTutor');
    });
  };
  /** Ctrl+Z or redo. Of what they typed themselves it may take out words. */
  const step = async (what: 'undo' | 'redo') => {
    const on = editor();
    if (!on) return;
    const depth = undoDepth(on.state);
    const before = screen();
    on.commands[what]();
    const after = new Set(screen());
    if (isOwn[what === 'undo' ? depth : depth + 1]) {
      for (const word of before) if (!after.has(word)) mayBeGone.add(word);
    }
    for (const word of after) if (!before.includes(word)) mayBeGone.delete(word);
    await pass(r(300));
  };
  const additions = () => server.db.listNoteAdditions(note().id);
  const wordsOf = (json: unknown) => wordsIn(JSON.stringify(json ?? ''));
  /** In all versions of the note from before. */
  const kept = () =>
    server.db
      .listNotesBefore(note().id)
      .flatMap(({ id }) => wordsIn(server.db.getNoteBefore(note().id, id)!.content));
  const missing = (from: readonly string[]) => {
    const there = new Set(from);
    return [...theirs].filter((word) => !there.has(word) && !mayBeGone.has(word));
  };

  const type = async () => {
    const on = editor();
    if (!on) return;
    const ends: number[] = [];
    on.state.doc.descendants((node, pos) => {
      for (const { 0: word, index } of node.text?.matchAll(/\S+/g) ?? []) {
        ends.push(pos + index + word.length);
      }
    });
    if (ends.length > 0 && r(3) > 0) on.commands.setTextSelection(pick(ends));
    else {
      on.commands.focus('end');
      if (r(2)) on.commands.enter();
    }
    const word = `w${++words}${'abc'.slice(0, r(4))}`;
    const space = on.state.selection.$from.parent.content.size > 0 ? ' ' : '';
    for (const letter of space + word) {
      const { state, view } = editor()!;
      view.dispatch(state.tr.insertText(letter));
      await pass(r(120));
      if (!editor()) return;
    }
    // The tutor can take out the paragraph in which they have only begun.
    if (screen().includes(word)) theirs.add(word);
    if (r(4) === 0) editor()!.commands.enter();
  };

  const change = async () => {
    const { markdown } = noteForTutor(server.db, written.projectId, saved());
    const there = wordsIn(markdown);
    if (there.length === 0) return;
    const fresh = () => Array.from({ length: 1 + r(2) }, () => `t${++words}`).join(' ');
    const paragraphs = markdown.split('\n\n');
    const some = () => {
      const from = r(paragraphs.length);
      return paragraphs.slice(from, from + 1 + r(2)).join('\n\n');
    };
    const anew = () =>
      paragraphs
        .map((one) => (r(3) === 0 ? fresh() : r(4) === 0 ? '' : one))
        .filter(Boolean)
        .join('\n\n') || fresh();
    const places = [...new Set([pick(there), pick(there), pick(there)])];
    const ask = pick([
      () => ({ markdown: anew() }),
      () => ({ changes: [{ find: some(), replaceWith: r(2) ? '' : fresh() }] }),
      () => ({ changes: places.map((find) => ({ find, replaceWith: fresh() })) }),
      () => ({ changes: [{ find: pick(there), replaceWith: r(3) ? fresh() : '' }] }),
      // Puts back what an earlier one did, or does it again.
      () => {
        const old = additions().filter(({ place, markdown: now }) => place !== null && now !== '');
        if (old.length === 0) return { changes: [{ find: pick(there), replaceWith: fresh() }] };
        const { markdown: now, place } = pick(old);
        const [find, replaceWith] = r(2) ? [now, place!.replaces] : [place!.replaces, now];
        return { changes: [{ find, replaceWith }] };
      },
    ])();
    let made: ReturnType<typeof noteChanges>;
    try {
      made = noteChanges(markdown, ask);
    } catch {
      return;
    }
    // Now and then one more of the same reply.
    if (r(4) > 0) turn++;
    for (const { replaces, markdown: anewIn } of made.slice(0, NOTE_CHANGES_MAX)) {
      const place = { replaces, orAtEnd: false };
      server.tellTutorAdded(note().id, anewIn, place, `turn_${turn}`);
    }
    steps.push(`  ${JSON.stringify(made.map((one) => [one.replaces, one.markdown]))} turn_${turn}`);
    await pass(r(400));
  };

  const does: [name: string, often: number, does: () => Promise<unknown>][] = [
    ['type', 12, type],
    ['change', 8, change],
    [
      'add',
      2,
      () => {
        server.tellTutorAdded(note().id, `t${++words}`, undefined, `turn_${++turn}`);
        return pass(r(400));
      },
    ],
    ['rest', 5, () => pass(r(3) ? r(1_500) : r(8_000))],
    [
      'leave',
      3,
      () => {
        window.show([]);
        return pass(r(2) ? 1 : r(1_000));
      },
    ],
    [
      'show',
      6,
      () => {
        window.show([pick(places)]);
        return pass(r(2) ? 1 : 50 + r(1_000));
      },
    ],
    ['Ctrl+Z', 4, () => step('undo')],
    ['redo', 2, () => step('redo')],
    [
      'Keep',
      1,
      async () => {
        well();
        await pass(20_000);
        const before = additions().filter(({ swap }) => swap);
        undoButton()?.parentElement?.querySelector<HTMLElement>('[aria-label^="Keep"]')?.click();
        await pass(2_000);
        const left = new Set(additions().flatMap(({ id, swap }) => (swap ? [id] : [])));
        const there = new Set(screen());
        for (const { id, swap } of before) {
          if (left.has(id)) continue;
          for (const word of wordsOf(swap!.places)) if (!there.has(word)) givenUp.add(word);
        }
      },
    ],
    [
      'Undo',
      3,
      () => {
        undoButton()?.click();
        return pass(r(2) ? r(20) : r(1_500));
      },
    ],
    [
      'slow',
      2,
      () => {
        const most = 200 + r(3_000);
        server.busyMs = () => 1 + r(most);
        return pass(0);
      },
    ],
    [
      'refuses',
      2,
      () => {
        const one = 1 + r(3);
        server.refuses = (method) => /update|apply|settle/i.test(method) && r(one) === 0;
        return pass(0);
      },
    ],
    [
      'well',
      4,
      () => {
        well();
        return pass(0);
      },
    ],
    [
      'open the app again',
      1,
      async () => {
        well();
        await pass(40_000);
        void window.close();
        await pass(12_000);
        window.leave();
        server.leavePage();
        await open();
      },
    ],
    [
      'crash',
      1,
      async () => {
        server.leavePage();
        window.leave();
        await pass(20_000);
        const kept = JSON.stringify(server.db.listNoteAdditions(note().id).map((a) => a.swap));
        const there = new Set(wordsIn(saved().markdown + kept));
        for (const word of theirs) if (!there.has(word)) mayBeGone.add(word);
        well();
        await open();
      },
    ],
  ];
  const often = does.flatMap((one) => Array.from({ length: one[1] }, () => one));

  try {
    await open();
    follow();
    if (kind === 'note') {
      words = 17;
      for (let i = 1; i <= words; i++) theirs.add(`w${i}`);
      editor()!.commands.setContent({ type: 'doc', content: NOTE }, { emitUpdate: true });
    } else for (let i = 0; i < 5; i++) await type();
    await pass(3_000);
    for (let i = 0; i < STEPS; i++) {
      const [name, , doIt] = pick(often);
      follow();
      await doIt();
      steps.push(`${name}: ${editor() ? screen().join(' ') : 'closed'}`);
    }
    const said = (what: string) => `${kind}, seed ${seed}: ${what}\n${steps.join('\n')}`;

    well();
    await pass(45_000);
    window.show([]);
    await pass(3_000);
    window.show(['tab']);
    await pass(3_000);
    if (screen().join() !== wordsIn(saved().markdown).join()) return said('not what is saved');
    const nowhere = missing([...screen(), ...kept()]);
    if (nowhere.length > 0) return said(`not even in a version from before: ${nowhere.join(' ')}`);
    for (let clicks = 0; undoButton(); clicks++) {
      if (clicks === 60) return said('Undo never ends');
      undoButton()!.click();
      await pass(3_000);
      steps.push(`Undo: ${screen().join(' ')}`);
      wasLeft ||= window.host.textContent!.includes('can’t be undone here');
    }
    const lost = missing(wasLeft ? [...screen(), ...kept()] : screen()).filter(
      (word) => !givenUp.has(word),
    );
    return lost.length > 0 ? said(`lost ${lost.join(' ')}`) : null;
  } finally {
    window.leave();
    server.leavePage();
    await pass(60_000);
    server.db.close();
  }
}

// Beside the first ones some that went wrong when Undo still guessed what had been taken back.
const SEEDS_OF = { note: [1, 2, 3, 5, 9, 96], highlight: [1, 2, 18, 23, 61, 107, 114] };
const seedsOf = (kind: 'note' | 'highlight'): number[] => {
  if (SEED) return [Number(SEED)];
  return SEEDS ? Array.from({ length: Number(SEEDS) }, (_, i) => i + 1) : SEEDS_OF[kind];
};

describe('a note that the tutor changes while they write in it', () => {
  it.each(['note', 'highlight'] as const)(
    'loses nothing that they wrote (%s)',
    async (kind) => {
      const wrong: string[] = [];
      for (const seed of seedsOf(kind)) {
        const said = await session(kind, seed);
        if (said) wrong.push(said);
      }
      expect(wrong.join('\n\n')).toBe('');
    },
    300_000,
  );
});
