import { type ProjectStart, startsSuggested } from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import { setup } from './testing/scripted-chat.ts';

const start = (message: string, more: Partial<ProjectStart> = {}): ProjectStart => ({
  message,
  leadsTo: '15 minutes',
  resourceId: null,
  page: null,
  skillId: null,
  ...more,
});
const READ = start('Read Section 1 with me');
const SAID = start('Quiz me on Section 1');
const EXAM = start('Do one question of the exam with me');

async function setUp({ isSetUp = true } = {}) {
  const t = await setup({ hasSkills: true });
  const add = (title: string, projectId = t.project.id) =>
    t.db.insertResource({
      projectId,
      title,
      sha256: title,
      filePath: `/${title}.pdf`,
      captureProfile: 'text_first',
      pageCount: 2,
      toc: [],
    });
  if (isSetUp) {
    t.db.db.prepare("UPDATE projects SET setup_reply_id = 'm1' WHERE id = ?").run(t.project.id);
    t.db.setStarts(t.project.id, [READ, SAID]);
    await t.send(SAID.message);
  }
  const now = () => t.db.getProject(t.project.id)!.starts;
  const suggests = (...starts: ProjectStart[]): [string, unknown] => ['suggest_starts', { starts }];
  const sent = () => t.requests.at(-1)!;
  return { ...t, add, now, suggests, sent };
}

it('takes the place of what there was, and begins like that', async () => {
  const t = await setUp();
  t.add('exams');
  t.script.push({ calls: [t.suggests(EXAM)], text: '' });
  await t.send('Explain page 3');
  // What was asked for already is not there anymore.
  expect(t.sent().prompt).toContain(`in place of "${READ.message}".`);
  expect(startsSuggested(t.messages().at(-1)!.steps)).toEqual([EXAM]);
  expect(t.now()).toEqual([EXAM]);

  const { id: threadId } = t.db.createThread({
    projectId: t.project.id,
    scope: 'project',
    title: 'Exam',
    resourceId: null,
    pageNum: null,
    pinned: false,
  });
  const how = { providerId: 'opencode' as const, captureIds: [] };
  await t.turn(() => t.manager.sendMessage({ threadId, content: EXAM.message, ...how }));
  expect(t.sent().prompt).toContain('from what you suggested they do next');
  expect(t.sent().prompt).toContain('You told them: "15 minutes"');
});

it('is as before once the reply that suggested it is written anew', async () => {
  const t = await setUp();
  t.add('exams');
  t.script.push({ calls: [t.suggests(EXAM)], text: 'Here you are.' });
  await t.send('Explain page 3');
  const { id: messageId } = t.messages().at(-1)!;
  const again = { threadId: t.thread.id, providerId: 'opencode' as const, messageId };
  await t.turn(() => t.manager.regenerateReply(again));
  expect(t.now()).toEqual([READ]);
});

it('leaves the promise to a chat that began with an earlier one', async () => {
  const t = await setUp();
  t.add('exams');
  t.script.push({ calls: [t.suggests(EXAM)], text: 'Here you are.' });
  await t.send('Explain page 3');
  const [first] = t.messages();
  expect(first!.content).toBe(SAID.message);
  const again = { threadId: t.thread.id, providerId: 'opencode' as const, messageId: first!.id };
  // In the history that goes out with the next message.
  await t.send('And page 4');
  const { history } = t.sent();
  expect(history[0]!.content).toContain('You told them: "15 minutes"');
  await t.turn(() => t.manager.editMessage({ ...again, content: READ.message }));
  expect(t.sent().prompt).toContain('You told them: "15 minutes"');
});

it('is told what else there is to do as it is without the reply that is written anew', async () => {
  const t = await setUp();
  t.add('exams');
  t.script.push({ calls: [t.suggests(EXAM)], text: 'Here you are.' });
  await t.send('Explain page 3');
  const { id: messageId } = t.messages().at(-1)!;
  const again = { threadId: t.thread.id, providerId: 'opencode' as const, messageId };
  await t.turn(() => t.manager.regenerateReply(again));
  expect(t.sent().prompt).toContain(`in place of "${READ.message}".`);
  // What they ask for with this message is not among it.
  t.add('more');
  await t.send(READ.message);
  expect(t.sent().prompt).toContain('suggest what to do next with suggest_starts.');
});

it('can only be suggested in the reply that is told of new files, once a project is set up', async () => {
  const t = await setUp();
  const canSuggest = () => t.sent().mcpServer!.tools.includes('suggest_starts');
  await t.send('Explain page 3');
  expect(canSuggest()).toBe(false);
  t.add('exams');
  await t.send('Explain page 4');
  expect(canSuggest()).toBe(true);
  await t.send('Explain page 5');
  expect(canSuggest()).toBe(false);

  const never = await setUp({ isSetUp: false });
  never.add('exams');
  await never.send('Explain page 3');
  expect(never.sent().prompt).toContain('"exams"');
  expect(never.sent().prompt).not.toContain('suggest_starts');
  expect(never.sent().mcpServer!.tools).not.toContain('suggest_starts');
});

it('begins in a file of the project and with a study aid that there is', async () => {
  const t = await setUp();
  const exams = t.add('exams');
  const theirs = t.add('theirs', t.db.createProject({ name: 'Other' }).id);
  const good = { ...EXAM, resourceId: exams.id, page: 2, skillId: 'read-together' };
  const calls = [
    t.suggests({ ...EXAM, resourceId: theirs.id }),
    t.suggests({ ...EXAM, skillId: 'no-such-aid' }),
    t.suggests(good),
  ];
  t.script.push({ calls, text: 'Here you are.' });
  await t.send('Explain page 3');
  const [first, second, third] = t.answers.map(({ output }) => output);
  expect(first).toHaveProperty('error');
  expect(second).toHaveProperty('error');
  expect(third).toHaveProperty('note');
  expect(t.now()).toEqual([good]);
});
