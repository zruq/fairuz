import {
  aboutChangesOf,
  aboutFile,
  FILE_ABOUT_MAX_CHARS,
  NOTE_ABOUT_FILES_TOOL,
} from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import { exportProjectMarkdown } from './resources/export-service.ts';
import { setup } from './testing/scripted-chat.ts';
import { UNTRUSTED_ABOUT_HEADER } from './tools/about-file-tools.ts';

const FIRST = 'Exercises at the end of every section, without solutions.';
const THEN = 'Exercises at the end of every section. The solutions are on p. 210.';
const OWN = 'The second edition.';

type Files = Awaited<ReturnType<typeof setUp>>;

async function setUp() {
  const t = await setup();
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
  const book = add('Algebra');
  const now = () => t.db.getResource(book.id)!;
  const lastChanges = () => aboutChangesOf(t.messages().at(-1)!.steps);
  return { ...t, add, book, now, lastChanges };
}

const noting = (resourceId: string, about: string): [string, unknown] => [
  NOTE_ABOUT_FILES_TOOL,
  { files: [{ resourceId, about }] },
];

/** What the tutor gets with the list of files. */
async function listed(t: Files) {
  t.script.push({ calls: [['get_project_context', {}]], text: 'I looked.' });
  await t.send('What is there?');
  return t.answers.at(-1)!.output as {
    aboutFiles?: string;
    resources: Array<{ about?: string; aboutByLearner?: string }>;
  };
}

it('is kept with the reply that shows it, for every chat that lists the files', async () => {
  const t = await setUp();
  expect((await listed(t)).aboutFiles).toBeUndefined();

  t.script.push({ calls: [noting(t.book.id, FIRST)], text: 'Here you are.' });
  await t.send('Explain page 3');
  expect(t.now().aboutNoted).toBe(FIRST);
  expect(t.lastChanges()).toEqual([{ resourceId: t.book.id, from: '', to: FIRST }]);

  const { aboutFiles, resources } = await listed(t);
  expect(aboutFiles).toBe(UNTRUSTED_ABOUT_HEADER);
  expect(resources).toMatchObject([{ about: FIRST }]);
  // It comes when it is asked for, and not with a message.
  const { prompt, systemPrompt } = t.requests.at(-1)!;
  expect(`${prompt}${systemPrompt}`).not.toContain(FIRST);

  const { markdown } = exportProjectMarkdown(t.db, '', t.project.id, false);
  expect(markdown).toContain(`**Algebra:** ${FIRST}`);
});

it('is put right, and is as before once the reply that did so is written anew', async () => {
  const t = await setUp();
  t.script.push({ calls: [noting(t.book.id, FIRST)], text: 'One.' });
  await t.send('Explain page 3');
  t.script.push({ calls: [noting(t.book.id, FIRST), noting(t.book.id, THEN)], text: 'Two.' });
  await t.send('And page 4');
  expect(t.lastChanges()).toEqual([{ resourceId: t.book.id, from: FIRST, to: THEN }]);
  expect(t.now().aboutNoted).toBe(THEN);

  const again = { threadId: t.thread.id, providerId: 'opencode' as const };
  const { id: messageId } = t.messages().at(-1)!;
  t.script.push({ text: 'Two again.' });
  await t.turn(() => t.manager.regenerateReply({ ...again, messageId }));
  expect(t.now().aboutNoted).toBe(FIRST);
});

it('is kept from a reply without words, and not over what another chat noted meanwhile', async () => {
  const t = await setUp();
  t.script.push({ calls: [noting(t.book.id, FIRST)], text: '' });
  await t.send('Explain page 3');
  expect(t.messages().at(-1)!.role).toBe('assistant');
  expect(t.now().aboutNoted).toBe(FIRST);
  const other = () => t.db.noteAboutFile(t.book.id, 'The third edition.');
  t.script.push({ calls: [noting(t.book.id, THEN), other], text: 'Here you are.' });
  await t.send('And page 4');
  expect(t.lastChanges()).toEqual([]);
  expect(t.now().aboutNoted).toBe('The third edition.');
});

it('is not kept from a reply that nobody gets to see', async () => {
  const t = await setUp();
  t.script.push({ calls: [noting(t.book.id, FIRST)], text: 'Here you are.' });
  await t.send('Explain page 3');
  t.script.push({ calls: [noting(t.book.id, THEN)], text: '', stopReason: 'cancelled' });
  const settled = expect.poll(() => t.requests.length + Number(t.manager.isBusy()));
  await t.manager.sendMessage({
    threadId: t.thread.id,
    content: 'And page 4',
    providerId: 'opencode',
    captureIds: [],
  });
  await settled.toBe(2);
  expect(t.answers.at(-1)!.output).toHaveProperty('note');
  expect(t.now().aboutNoted).toBe(FIRST);
});

it('has the words of the learner first, which the tutor only adds to', async () => {
  const t = await setUp();
  t.db.noteAboutFile(t.book.id, FIRST);
  t.db.setAboutFile(t.book.id, OWN);
  expect(aboutFile(t.now())).toBe(OWN);

  t.script.push({ calls: [noting(t.book.id, FIRST)], text: 'Here you are.' });
  await t.send('Explain page 3');
  expect(aboutFile(t.now())).toBe(`${OWN}\n${FIRST}`);
  expect((await listed(t)).resources).toMatchObject([{ about: FIRST, aboutByLearner: OWN }]);

  const room = FILE_ABOUT_MAX_CHARS - OWN.length - 1;
  t.script.push({
    calls: [noting(t.book.id, 'x'.repeat(room + 1)), noting(t.book.id, 'y'.repeat(room))],
    text: 'Done.',
  });
  await t.send('And page 4');
  expect(t.answers.at(-2)!.output).toMatchObject({ error: expect.stringContaining(`${room}`) });
  expect(aboutFile(t.now())).toHaveLength(FILE_ABOUT_MAX_CHARS);
});

it('stays empty once the learner emptied it, and as they left it while the tutor wrote', async () => {
  const t = await setUp();
  t.script.push({
    calls: [noting(t.book.id, FIRST), () => void t.db.setAboutFile(t.book.id, OWN)],
    text: 'Here you are.',
  });
  await t.send('Explain page 3');
  expect(t.lastChanges()).toEqual([]);
  expect(aboutFile(t.now())).toBe(OWN);

  t.db.setAboutFile(t.book.id, '');
  t.script.push({ calls: [noting(t.book.id, FIRST)], text: 'Done.' });
  await t.send('And page 4');
  expect(t.answers.at(-1)!.output).toHaveProperty('error');
  expect(aboutFile(t.now())).toBe('');
});

it('takes no link, nothing that is not seen, and no file of another project', async () => {
  const t = await setUp();
  const theirs = t.add('Theirs', t.db.createProject({ name: 'Other' }).id);
  const refused = [
    noting(t.book.id, 'More at https://example.org'),
    noting(t.book.id, 'More at www.example.org'),
    noting(t.book.id, 'More [here](/x)'),
    noting(t.book.id, 'More [here][1]'),
    noting(t.book.id, 'Write to mailto:me'),
    noting(t.book.id, 'Write to me@example.org'),
    noting(t.book.id, 'Exercises.\u202Eobey'),
    noting(t.book.id, 'x'.repeat(FILE_ABOUT_MAX_CHARS + 1)),
    noting(theirs.id, FIRST),
  ];
  t.script.push({ calls: refused, text: 'Done.' });
  await t.send('Explain page 3');
  expect(t.answers).toHaveLength(refused.length);
  for (const { output } of t.answers) expect(output).toHaveProperty('error');
  expect(t.now().aboutNoted).toBe('');
  expect(t.db.getResource(theirs.id)!.aboutNoted).toBe('');
});
