import { FILE_TITLE_MAX_CHARS, titlesSuggested } from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import { setup } from './testing/scripted-chat.ts';

const ADDED = 'Added to the project since you last looked';

async function setUp() {
  const t = await setup();
  const add = (title: string, more: { titleIsOwn?: boolean; projectId?: string } = {}) =>
    t.db.insertResource({
      projectId: t.project.id,
      title,
      sha256: title,
      filePath: `/${title}.pdf`,
      captureProfile: 'text_first',
      pageCount: 2,
      toc: [],
      ...more,
    });
  const lastPrompt = () => t.requests.at(-1)!.prompt;
  return { ...t, add, lastPrompt };
}

it('is told with the next message which files came in, each of them once', async () => {
  const t = await setUp();
  t.add('scan_1');
  t.add('scan_2');
  await t.send('Explain page 3');
  expect(t.lastPrompt()).toContain(ADDED);
  expect(t.lastPrompt()).toMatch(/"scan_1".*"scan_2"/s);
  t.add('scan_3');
  await t.send('And page 4');
  expect(t.lastPrompt()).toContain('"scan_3"');
  expect(t.lastPrompt()).not.toContain('"scan_1"');
  await t.send('And page 5');
  expect(t.lastPrompt()).not.toContain(ADDED);
});

it('is told again with a message that is asked again, and after a reply that never came', async () => {
  const t = await setUp();
  t.add('scan_1');
  t.script.push({ text: 'I', stopReason: 'cancelled' });
  await t.send('Explain page 3');
  await t.send('Are you there?');
  expect(t.lastPrompt()).toContain('"scan_1"');
  const again = { threadId: t.thread.id, providerId: 'opencode' as const };
  const { id: messageId } = t.messages().at(-1)!;
  await t.turn(() => t.manager.regenerateReply({ ...again, messageId }));
  expect(t.lastPrompt()).toContain('"scan_1"');
  await t.send('Go on');
  expect(t.lastPrompt()).not.toContain(ADDED);
});

it('is told again once the message that told of it is gone, or its answer was asked for in vain', async () => {
  const t = await setUp();
  const again = { threadId: t.thread.id, providerId: 'opencode' as const };
  await t.send('Hello');
  t.add('scan_1');
  await t.send('Explain page 3');
  const [first] = t.messages();
  await t.turn(() => t.manager.editMessage({ ...again, messageId: first!.id, content: 'Hi' }));
  expect(t.lastPrompt()).toContain('"scan_1"');

  t.script.push({ text: 'I', stopReason: 'cancelled' });
  const { id: messageId } = t.messages().at(-1)!;
  await t.turn(() => t.manager.regenerateReply({ ...again, messageId }));
  await t.send('Go on');
  expect(t.lastPrompt()).toContain('"scan_1"');
  await t.send('And on');
  expect(t.lastPrompt()).not.toContain(ADDED);
});

it('suggests a title for each file, also one after the other', () => {
  const step = (resourceId: string, title: string) => ({
    toolName: 'suggest_file_titles',
    isError: false,
    input: { fileTitles: [{ resourceId, title }] },
  });
  const steps = [step('a', 'Exams'), step('b', 'Notes'), step('a', 'Past exams')];
  expect(titlesSuggested(steps)).toEqual([
    { resourceId: 'a', title: 'Past exams' },
    { resourceId: 'b', title: 'Notes' },
  ]);
});

it('suggests a title and gives none itself, also in a reply without words', async () => {
  const t = await setUp();
  const { id: resourceId } = t.add('scan_1');
  const fileTitles = [{ resourceId, title: 'Past exams' }];
  t.script.push({ calls: [['suggest_file_titles', { fileTitles }]], text: '' });
  await t.send('Explain page 3');
  expect(titlesSuggested(t.messages().at(-1)!.steps)).toEqual(fileTitles);
  expect(t.db.getResource(resourceId)).toMatchObject({ title: 'scan_1', titleIsOwn: false });
});

it('suggests none for a title that the learner chose, for one they could not see, or elsewhere', async () => {
  const t = await setUp();
  const own = t.add('My exams', { titleIsOwn: true });
  const renamed = t.add('scan_1');
  t.db.renameResource(renamed.id, 'My notes');
  const plain = t.add('scan_2');
  const theirs = t.add('scan_3', { projectId: t.db.createProject({ name: 'Other' }).id });
  const refused = [
    [own.id, 'Past exams'],
    [renamed.id, 'Notes'],
    [plain.id, 'Past\u202Eexams'],
    [plain.id, 'x'.repeat(FILE_TITLE_MAX_CHARS + 1)],
    [theirs.id, 'Past exams'],
  ].map(([resourceId, title]): [string, unknown] => [
    'suggest_file_titles',
    { fileTitles: [{ resourceId, title }] },
  ]);
  t.script.push({ calls: refused, text: 'Done.' });
  await t.send('Explain page 3');
  expect(t.answers).toHaveLength(refused.length);
  for (const { output } of t.answers) expect(output).toHaveProperty('error');
  expect(titlesSuggested(t.messages().at(-1)!.steps)).toEqual([]);
});

it('is offered once a project is set up, or never was', async () => {
  const { db, executor, project } = await setUp();
  const isOffered = async (setsUpProject: boolean) =>
    (await executor.toolsFor({ projectId: project.id, setsUpProject })).some(
      ({ name }) => name === 'suggest_file_titles',
    );
  expect(await isOffered(false)).toBe(true);
  expect(await isOffered(true)).toBe(false);
  db.db.prepare("UPDATE projects SET setup_reply_id = 'm1' WHERE id = ?").run(project.id);
  expect(await isOffered(true)).toBe(true);
});
