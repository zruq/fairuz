import type { MessageStep } from '@fairuz/contracts';
import { describe, expect, it, onTestFinished } from 'vite-plus/test';
import { replacePlugins } from '../../plugins/plugins.ts';
import { whiteboards } from '../../plugins/testing/ours.ts';
import { toRows, withoutCards } from './step-rows.ts';

const read = (pageNum: number, more: Partial<MessageStep> = {}): MessageStep => ({
  toolName: 'mcp__fairuz__read_pdf_page',
  input: { resourceId: 'book', pageNum },
  isError: false,
  ...more,
});

describe('step rows', () => {
  it('says once that a limit was reached, not each page that was refused', () => {
    const refused = [30, 31, 32].map((page) => read(page, { isError: true, limit: 'reply' }));
    const steps = [read(3), ...refused, { toolName: 'save_quiz', isError: false }];
    expect(toRows(steps).map((row) => row.label)).toEqual([
      'Read page 3',
      'Reached the reading limit for one reply',
      'Saved to project',
    ]);
  });

  it('says nothing of what failed first, also when what came of it is a card', () => {
    const quiz = (isError: boolean): MessageStep => ({
      toolName: 'save_quiz',
      input: { title: 'Kernels' },
      isError,
    });
    const labels = (steps: MessageStep[]) => toRows(withoutCards(steps)).map((row) => row.label);
    expect(labels([quiz(true), read(3), quiz(false)])).toEqual(['Read page 3', 'Saved to project']);
    expect(labels([quiz(true), read(3)])).toEqual([
      'Couldn’t save the quiz “Kernels”',
      'Read page 3',
    ]);
    const ask = (isError: boolean): MessageStep => ({ toolName: 'ask_learner', isError });
    expect(labels([ask(true), ask(false)])).toEqual([]);
    expect(labels([ask(true)])).toEqual(['Couldn’t ask you a question']);
  });

  it('names the pages that were read, not all that were asked for', () => {
    const input = { resourceId: 'book', pageNum: 3, toPage: 40 };
    const stopped = read(3, { input, pages: { from: 3, to: 17 }, limit: 'chat' });
    expect(toRows([stopped]).map((row) => row.label)).toEqual([
      'Read pages 3–17',
      'Reached the reading limit for this chat. A new chat can read more.',
    ]);
    // Before its result is in, and when it could read just one.
    expect(toRows([read(3, { input })])[0]?.label).toBe('Read pages 3–40');
    expect(toRows([read(3, { input, pages: { from: 3, to: 3 } })])[0]?.label).toBe('Read page 3');
  });

  it('gives each web search its exact words and the pages it found', () => {
    const webPages = [{ title: 'Emmy Noether', url: 'https://en.wikipedia.org/wiki/Emmy_Noether' }];
    const search = { toolName: 'web_search', isError: false };
    const rows = toRows([
      { ...search, input: { query: 'Noether 1921 ideals' }, webPages },
      { ...search, input: { url: 'https://www.example.org/a' } },
      { ...search, input: { url: 'https://my-bank.com.sign-in.accounts.evil.example/a' } },
    ]);
    expect(rows.map((row) => row.label)).toEqual([
      'Searched the web for “Noether 1921 ideals”',
      'Looked at a web page on example.org',
      'Looked at a web page on …m.sign-in.accounts.evil.example',
    ]);
    expect(rows[0]?.webPages).toEqual(webPages);
  });

  it('shows plots that are for the learner, once calculations can be seen', () => {
    const plot = (showsPictures: boolean): MessageStep => ({
      toolName: 'run_python_sandbox',
      isError: false,
      output: {
        claim: 'A parabola',
        code: '',
        stdout: '',
        stderr: '',
        passed: true,
        durationMs: 1,
        pictures: [{ drawingId: 'drw_1', width: 640, height: 480 }],
        showsPictures,
      },
    });
    const pictures = (isShown: boolean, showsWork: boolean) =>
      toRows([plot(isShown)], undefined, { showsWork })[0]?.pictures?.map((p) => p.drawingId);
    expect(pictures(true, true)).toEqual(['drw_1']);
    // It can give away the answer of a quiz.
    expect(pictures(true, false)).toBeUndefined();
    expect(pictures(false, true)).toBeUndefined();

    // Called a plot only where it is seen: else the words would say that there is one.
    const label = (isShown: boolean, showsWork: boolean) =>
      toRows([plot(isShown)], undefined, { showsWork })[0]?.label;
    expect(label(true, true)).toBe('Plotted a graph');
    expect(label(true, false)).toBe('Ran a calculation');
    expect(label(false, true)).toBe('Ran a calculation');
    expect(toRows([plot(true), plot(false)])).toHaveLength(1);
  });

  it('shows no limit that helpers read past', () => {
    const helpers: MessageStep = {
      toolName: 'read_with_helpers',
      isError: false,
      helpers: { pages: 20, model: 'Small' },
    };
    const labels = (steps: MessageStep[]) => toRows(steps).map((row) => row.label);
    const limited = read(3, { limit: 'reply' });
    expect(labels([limited, helpers])).toEqual(['Read page 3', 'Helpers read 20 pages (Small)']);
    // They failed, or the tutor went on reading after them.
    const reached = 'Reached the reading limit for one reply';
    expect(labels([limited, { ...helpers, isError: true }])).toContain(reached);
    expect(labels([helpers, limited]).at(-1)).toBe(reached);
  });

  it('keeps what each of two alike steps did', () => {
    const helpers: MessageStep = {
      toolName: 'read_with_helpers',
      isError: false,
      helpers: { pages: 20, model: 'Small' },
    };
    expect(toRows([helpers, helpers])).toHaveLength(2);

    const page = (name: string) => ({ title: name, url: `https://example.org/${name}` });
    const search = { toolName: 'web_search', input: { query: 'Noether' }, isError: false };
    const rows = toRows([
      { ...search, webPages: [page('a'), page('b')] },
      { ...search, webPages: [page('b'), page('c')] },
      search,
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.webPages).toEqual([page('a'), page('b'), page('c')]);
  });

  it('opens calculations only where no quiz still asks for what they found', () => {
    const calculation = (claim: string, more = {}): MessageStep => ({
      toolName: 'run_python_sandbox',
      isError: false,
      output: { claim, code: 'x', stdout: '', stderr: '', passed: true, durationMs: 1, ...more },
    });
    const steps = [calculation('It is 3'), calculation('It is 4', { passed: false })];
    const open = toRows(steps, undefined, { showsWork: true });
    expect(open.map((row) => row.label)).toEqual(['Ran a calculation', 'Ran a calculation']);
    expect(open.map((row) => row.calculation?.claim)).toEqual(['It is 3', 'It is 4']);
    // Closed they all read alike.
    expect(toRows(steps)).toMatchObject([{ label: 'Ran a calculation', calculation: null }]);
    const stopped = toRows([calculation('It is 5', { timedOut: true, passed: false })]);
    expect(stopped[0]?.label).toBe('A calculation didn’t work');
  });

  it('says what did not work, and which one where that is known', () => {
    const failure = (toolName: string, input: object = {}) => {
      const step = { toolName: `mcp__fairuz__${toolName}`, input, isError: true };
      const [row] = toRows([step], ({ id }) => ({ np_1: 'Cosets', pi_1: 'Cells by June' })[id]);
      return row?.label;
    };
    expect(failure('read_pdf_page', { resourceId: 'book', pageNum: 99 })).toBe(
      'Couldn’t read page 99',
    );
    expect(failure('render_pdf_page', { resourceId: 'book', pageNum: 3, toPage: 7 })).toBe(
      'Couldn’t read pages 3–7',
    );
    expect(failure('save_quiz', { title: 'Maps on $V$' })).not.toContain('$');
    expect(failure('save_quiz')).toBe('Couldn’t save a quiz');
    expect(failure('append_to_note', { noteTitle: 'Summary' })).toBe(
      'Couldn’t write in the note “Summary”',
    );
    expect(failure('change_note', { notePageId: 'np_1' })).toBe(
      'Couldn’t write in the note “Cosets”',
    );
    expect(failure('open_item', { kind: 'note', id: 'np_1' })).toBe('Couldn’t open “Cosets”');
    expect(failure('open_item', { kind: 'note', id: 'np_9' })).toBe('Couldn’t open an item');
    expect(failure('get_weak_spots')).toBe('Couldn’t look something up');
    // Of a plugin, whose words are only for what it did.
    onTestFinished(replacePlugins([whiteboards]));
    expect(failure('whiteboards_draw', { boardTitle: 'Cell' })).toBe(
      'Something didn’t work with “Cell”',
    );
    expect(failure('whiteboards_draw', { itemId: 'pi_1' })).toBe(
      'Something didn’t work with “Cells by June”',
    );
    expect(failure('whiteboards_draw')).toBe('Something didn’t work in “Whiteboards”');
    expect(failure('gone_plugin_make')).toBe('Something didn’t work');
  });

  it('calls nothing done that failed, whatever the tool', () => {
    const done = toRows([{ toolName: 'save_quiz', isError: false }])[0]?.label;
    onTestFinished(replacePlugins([whiteboards]));
    for (const toolName of ['get_artifact', 'merge_topics', 'log_mistake', 'whiteboards_draw']) {
      const label = (isError: boolean) => toRows([{ toolName, isError }])[0]?.label;
      expect([done, label(false)]).not.toContain(label(true));
      expect(label(true)).toMatch(/n’t /);
    }
  });

  it('names the file of each step where several are looked at', () => {
    const titles: Record<string, string> = { book: 'Course book', exam: 'Exam' };
    const steps = [read(1), read(1, { input: { resourceId: 'exam', pageNum: 1 } })];
    const itemTitle = ({ id }: { id: string }) => titles[id];
    // Without them, two files read alike and show as one step.
    expect(toRows(steps, itemTitle)).toHaveLength(1);
    expect(toRows(steps, itemTitle, { namesFiles: true }).map((row) => row.label)).toEqual([
      'Read page 1 · \u2068Course book\u2069',
      'Read page 1 · \u2068Exam\u2069',
    ]);
  });

  it('leaves out what shows as a card, unless it failed', () => {
    const asked: MessageStep = { toolName: 'ask_learner', isError: false };
    const proposed: MessageStep = { toolName: 'propose_project_setup', isError: false };
    const failed = { ...proposed, isError: true };
    expect(withoutCards([read(1), asked, proposed, failed])).toEqual([read(1), failed]);
  });

  it('leaves out drawing on a page: what is there has a row, and nothing else is to be known', () => {
    const drew = { resourceId: 'book', pageNum: 1, drawingId: 'd', numbers: [] };
    const drawn: MessageStep = { toolName: 'draw_on_page', isError: false, drew };
    const nothing: MessageStep = { toolName: 'mcp__fairuz__draw_on_page', isError: false };
    const failed: MessageStep = { toolName: 'draw_on_page', isError: true };
    expect(withoutCards([drawn, nothing, failed])).toEqual([]);
    const underWay = { ...nothing, input: { resourceId: 'book', pageNum: 4 }, isUnderWay: true };
    expect(toRows([underWay]).map(({ label }) => label)).toEqual(['Drawing on page 4']);
  });

  it('leaves out what has a row under the reply: marks that were made, and a line to remember', () => {
    const made: MessageStep = {
      toolName: 'mark_passages',
      isError: false,
      marked: { resourceId: 'book', cropIds: ['mark_1'] },
    };
    const takenOff: MessageStep = { toolName: 'mark_passages', isError: false };
    const offered: MessageStep = { toolName: 'suggest_to_remember', isError: false };
    // Whether it changed anything is for the row to say.
    const wrote: MessageStep = { toolName: 'update_purpose', isError: false };
    const noted: MessageStep = { toolName: 'note_about_files', isError: false };
    const named: MessageStep = { toolName: 'suggest_file_titles', isError: false };
    const next: MessageStep = { toolName: 'suggest_starts', isError: false };
    const all = [made, takenOff, offered, wrote, noted, named, next];
    expect(withoutCards(all)).toEqual([takenOff]);
  });

  it('leaves out that the tutor got a recipe, also when that failed', () => {
    const got: MessageStep = { toolName: 'get_recipe', isError: false };
    expect(withoutCards([got, read(1), { ...got, isError: true }])).toEqual([read(1)]);
  });
});
