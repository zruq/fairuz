import {
  type PluginManifest,
  type PluginToolCall,
  type SkillDefinition,
  SkillFrontmatterSchema,
} from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { QUESTIONS, quiz, setup } from './testing/scripted-chat.ts';
import { QuizService } from './workflows/quiz-service.ts';

/** Something that a plugin makes with the learner over several replies: a deck of cards. */

const object = { type: 'object', properties: {} };
const manifest: PluginManifest = {
  id: 'decks',
  name: 'Decks',
  tools: [
    { name: 'decks_make', description: 'Makes a deck.', jsonSchema: object },
    { name: 'decks_change', description: 'Changes one.', jsonSchema: object, onlyWithItems: true },
    { name: 'decks_set', description: 'Makes a set of decks.', jsonSchema: object },
  ],
};
const aid: SkillDefinition = {
  frontmatter: SkillFrontmatterSchema.parse({
    id: 'decks/make',
    name: 'Deck',
    description: 'Cards to know something by heart.',
    primitive: 'thread',
    message: 'Make me a deck.',
    schemaVersion: 1,
  }),
  pack: 'plugins',
  body: 'One fact a card.',
  filePath: 'aids/make.md',
  updatedAt: '2026-12-24T00:00:00.000Z',
  plugin: {
    id: 'decks',
    kind: 'deck',
    tools: ['decks_make', 'decks_change', 'decks_set'],
    onPassage: false,
    onFirstPages: false,
    recipeOnly: false,
    takesReplies: {
      called: 'deck',
      tool: 'decks_make',
      meanwhile: 'Ask what they know already, or call decks_make.',
      quizIsIn: 'Leave out the cards they got right.',
    },
  },
};
const PICKED = { skillId: 'decks/make' };

/** Another plugin that does the same with timelines, and says nothing of what a quiz decides. */
const timelines: PluginManifest = {
  id: 'timelines',
  name: 'Timelines',
  tools: [{ name: 'timelines_make', description: 'Makes a timeline.', jsonSchema: object }],
};
const timelineAid: SkillDefinition = {
  ...aid,
  frontmatter: { ...aid.frontmatter, id: 'timelines/make', name: 'Timeline' },
  plugin: {
    ...aid.plugin!,
    id: 'timelines',
    kind: 'timeline',
    tools: ['timelines_make'],
    takesReplies: {
      called: 'timeline',
      tool: 'timelines_make',
      meanwhile: 'Ask from which year on, or call timelines_make.',
      quizIsIn: '',
    },
  },
};
const TIMELINE = { skillId: 'timelines/make' };

/** One more aid of the first plugin: it ends with the same tool, in one reply. */
const quickAid: SkillDefinition = {
  ...aid,
  frontmatter: { ...aid.frontmatter, id: 'decks/quick', name: 'Quick deck' },
  body: 'Ten cards, and no questions.',
  plugin: { ...aid.plugin!, takesReplies: undefined },
};
/** And one that makes something else, also over several replies. */
const setAid: SkillDefinition = {
  ...aid,
  frontmatter: { ...aid.frontmatter, id: 'decks/set', name: 'Set' },
  plugin: {
    ...aid.plugin!,
    takesReplies: { called: 'set', tool: 'decks_set', meanwhile: 'Ask which decks.', quizIsIn: '' },
  },
};
const CONTENT = { data: '{}', dataVersion: 1, markdown: null };

async function chat() {
  const t = await setup({
    plugins: [
      { manifest, aids: [aid, quickAid, setAid] },
      { manifest: timelines, aids: [timelineAid] },
    ],
  });
  const calls: PluginToolCall[] = [];
  /** Stands in for the window, where the code of the plugin runs. */
  t.executor.pluginCalls.serve({
    send: (event) => {
      if (event.kind !== 'pluginTool.called') return;
      const { call } = event;
      calls.push(call);
      const { itemId, title = 'Verbs' } = call.input as { itemId?: string; title?: string };
      const content = { data: JSON.stringify(call.input), dataVersion: 1, markdown: title };
      const kind = call.toolName === 'timelines_make' ? 'timeline' : 'deck';
      const target = itemId
        ? ({ to: 'item', itemId, kind } as const)
        : ({ to: 'new_item', kind, title, numbered: false } as const);
      setImmediate(() => {
        t.executor.pluginCalls.save(call.callId, { target, content });
        const answer = { ok: true, text: 'Saved.', isCut: false, imageDrawingId: null } as const;
        t.executor.pluginCalls.finish(call.callId, answer);
      });
    },
  });
  const quizzes = new QuizService({ db: t.db, providers: t.manager, onAttemptSaved: () => {} });
  return {
    ...t,
    calls,
    quizzes,
    /** The learner hands in a quiz, the last one unless it is named. */
    handIn: (artifactId = t.db.listArtifacts({ projectId: t.project.id }).at(-1)!.id) => {
      const run = quizzes.start(t.project.id, artifactId);
      quizzes.submit({ runId: run.id, answers: {} });
      return { artifactId, runId: run.id };
    },
    /** As when Fairuz was closed before the reply was saved. */
    loseReply: () =>
      t.db.db.prepare('DELETE FROM messages WHERE id = ?').run(t.messages().at(-1)!.id),
    edit: (messageId: string, content: string) =>
      t.turn(() =>
        t.manager.editMessage({
          threadId: t.thread.id,
          messageId,
          content,
          providerId: 'opencode',
        }),
      ),
    prompt: () => t.requests.at(-1)!.prompt,
    decks: () => t.db.items.list(t.project.id).map(({ id, title }) => ({ id, title })),
    answer: () => JSON.stringify(t.answers.at(-1)!.output),
    /** In a chat that has nothing to do with any, or with this recipe. */
    offered: async (skillId?: string) =>
      (await t.executor.toolsFor({ projectId: t.project.id, skillId }))
        .map(({ name }) => name)
        .filter((name) => name.startsWith('decks_')),
  };
}
const make = (input: object = {}): [string, unknown] => ['decks_make', input];

describe('what a plugin makes over several replies', () => {
  it('is told of with each message until it is there', async () => {
    const t = await chat();
    t.script.push(
      { ask: QUESTIONS, calls: [make()], text: '' },
      { text: 'Of course.' },
      { calls: [make()], text: 'Here it is.' },
    );
    await t.send('Make me a deck.', undefined, PICKED);
    expect(t.prompt()).toContain('One fact a card.');
    // Guessing the answers would make the questions pointless.
    expect(t.answer()).toContain('make the deck once they have answered');
    await t.send('The irregular ones');
    expect(t.prompt()).toContain(
      'You are still making this learner’s deck in this chat; nothing is saved yet.',
    );
    expect(t.prompt()).toContain('Ask what they know already, or call decks_make.]');
    await t.send('Go on');
    expect(t.decks()).toMatchObject([{ title: 'Verbs' }]);
    await t.send('Thanks');
    expect(t.prompt()).not.toContain('still making');
  });

  it('needs its recipe first, but not for one that is there', async () => {
    const t = await chat();
    t.script.push(
      { calls: [make()], text: 'Hm.' },
      { calls: [['get_recipe', PICKED], make()], text: 'Here it is.' },
    );
    await t.send('I want cards');
    expect(t.answer()).toContain('Call get_recipe with skillId decks/make');
    expect(t.decks()).toEqual([]);
    await t.send('Go on');
    const [deck] = t.decks();
    const other = await chat();
    const there = other.db.items.create({
      pluginId: 'decks',
      kind: 'deck',
      projectId: other.project.id,
      title: 'Nouns',
    });
    other.script.push({ calls: [make({ itemId: there.id })], text: 'Made again.' });
    await other.send('Make it again');
    expect(other.decks()).toEqual([{ id: there.id, title: 'Nouns' }]);
    expect(deck).toMatchObject({ title: 'Verbs' });
  });

  it('begins with a quiz on the way, which says what it is for', async () => {
    const t = await chat();
    t.script.push(
      { calls: [['save_quiz', quiz('diagnostic')]], text: 'Take it first.' },
      { text: 'Of course.' },
      { calls: [make()], text: 'Here it is.' },
    );
    await t.send('Make me a deck.', undefined, PICKED);
    const [saved] = t.db.listArtifacts({ projectId: t.project.id });
    expect(saved).toMatchObject({ payload: { mode: 'diagnostic' }, skillId: 'decks/make' });
    await t.send('What is a verb?');
    expect(t.prompt()).toContain('have not started it');
    const quizzes = new QuizService({ db: t.db, providers: t.manager, onAttemptSaved: () => {} });
    const run = quizzes.start(t.project.id, saved!.id);
    quizzes.submit({ runId: run.id, answers: {} });
    const quizRef = { artifactId: saved!.id, runId: run.id };
    await t.send('', undefined, { quizRef });
    expect(t.prompt()).toContain('[Leave out the cards they got right.]');
    // A quiz after that is an ordinary one.
    t.script.push({ calls: [['save_quiz', quiz('diagnostic')]], text: 'Here.' });
    await t.send('Test me');
    const starts = t.db.listArtifacts({ projectId: t.project.id }).map(({ skillId }) => skillId);
    expect(starts).toHaveLength(2);
    expect(starts).toContain(null);
  });

  it('goes on in a new chat when the one of the quiz is gone, and the quiz belongs to that', async () => {
    const t = await chat();
    t.script.push({ calls: [['save_quiz', quiz('diagnostic')]], text: 'Take it first.' });
    await t.send('Make me a deck.', undefined, PICKED);
    const quizRef = t.handIn();
    const chatOf = () => t.quizzes.current(t.project.id, quizRef.artifactId).threadId;
    expect(chatOf()).toBe(t.thread.id);
    t.db.deleteThread(t.thread.id);
    expect(chatOf()).toBeNull();

    const begin = (more: object) => {
      const { id: threadId } = t.db.createThread({
        projectId: t.project.id,
        scope: 'project',
        title: 'Another',
        resourceId: null,
        pageNum: null,
        pinned: false,
      });
      return t.turn(() =>
        t.manager.sendMessage({
          threadId,
          content: '',
          providerId: 'opencode',
          captureIds: [],
          quizRef,
          ...more,
        }),
      );
    };
    // Asking about it elsewhere does not bring later results there, nor does a study aid for one question.
    await begin({ content: 'Why is the first one wrong?' });
    await begin({ content: 'Why?', ...PICKED, quizRef: { ...quizRef, itemId: 'q1' } });
    expect(chatOf()).toBeNull();
    t.script.push({ calls: [make()], text: 'Here it is.' });
    const { userMessage } = await begin(PICKED);
    expect(chatOf()).toBe(userMessage.threadId);
    expect(t.decks()).toMatchObject([{ title: 'Verbs' }]);
  });

  it('is made again under its id when the reply that made it is gone', async () => {
    const t = await chat();
    t.script.push(
      { ask: QUESTIONS, text: '' },
      { calls: [make()], text: 'Here it is.' },
      { calls: [make({ title: 'All verbs' })], text: 'Hm.' },
    );
    await t.send('Make me a deck.', undefined, PICKED);
    const { userMessage } = await t.send('Some');
    const [deck] = t.decks();
    await t.edit(userMessage.id, 'All of them');
    expect(t.prompt()).toContain('the one that is saved is from an earlier try');
    expect(t.prompt()).toContain(`you made "Verbs" (itemId=${deck!.id}). That is still there.`);
    expect(t.answer()).toContain(`Pass that itemId to make it again`);
    expect(t.decks()).toEqual([deck]);

    // They can want another one beside it.
    t.script.push({
      calls: [make({ title: 'All verbs' }), make({ title: 'All verbs' })],
      text: 'Two, then.',
    });
    await t.edit(userMessage.id, 'All of them, as well');
    expect(t.decks()).toMatchObject([{ title: 'Verbs' }, { title: 'All verbs' }]);
    await t.send('Thanks');
    expect(t.prompt()).not.toContain('no longer in this chat');
  });

  it('waits behind a quiz for a try that is gone', async () => {
    const t = await chat();
    t.script.push(
      { ask: QUESTIONS, text: '' },
      { calls: [make()], text: 'Here it is.' },
      { calls: [['save_quiz', quiz('diagnostic')]], text: 'Take it first.' },
    );
    await t.send('Make me a deck.', undefined, PICKED);
    const { userMessage } = await t.send('No quiz');
    const [deck] = t.decks();
    await t.edit(userMessage.id, 'With a quiz');
    t.script.push({ calls: [make({ itemId: deck!.id })], text: 'Here it is again.' });
    await t.send('Done');
    expect(t.prompt()).toContain(`(itemId=${deck!.id})`);
    expect(t.decks()).toEqual([deck]);
    // It is there again, and nothing is left of the first try.
    await t.send('Thanks');
    expect(t.prompt()).not.toContain('no longer in this chat');

    // Another one is another one.
    t.script.push({ calls: [make({ title: 'Nouns' })], text: 'Here they are.' });
    await t.send('Now one of nouns', undefined, PICKED);
    expect(t.prompt()).not.toContain('no longer in this chat');
    expect(t.decks()).toMatchObject([{ id: deck!.id }, { title: 'Nouns' }]);
  });

  it('makes another beside one that was made again and that the learner uses', async () => {
    const t = await chat();
    t.script.push({ ask: QUESTIONS, text: '' }, { calls: [make()], text: 'Here it is.' });
    await t.send('Make me a deck.', undefined, PICKED);
    const { userMessage } = await t.send('Some');
    const [deck] = t.decks();
    t.db.items.update(deck!.id, { ...CONTENT, markdown: 'Mine' });
    t.script.push({ calls: [make({ itemId: deck!.id })], text: 'Again.' });
    await t.edit(userMessage.id, 'All of them');
    expect(t.prompt()).toContain(
      `(itemId=${deck!.id}, which they have changed themselves since: read it first`,
    );
    t.script.push({ calls: [make({ title: 'Nouns' })], text: 'Here they are.' });
    await t.send('And one of nouns');
    expect(t.decks()).toMatchObject([{ id: deck!.id }, { title: 'Nouns' }]);
  });

  it('is found when the reply that made it was never saved', async () => {
    const t = await chat();
    t.script.push({ ask: QUESTIONS, text: '' }, { calls: [make()], text: 'Here it is.' });
    await t.send('Make me a deck.', undefined, PICKED);
    await t.send('Some');
    const [deck] = t.decks();
    t.loseReply();
    t.script.push({ calls: [make({ title: 'Verbs again' })], text: 'Hm.' });
    await t.send('Go on');
    expect(t.prompt()).toContain(`you made "Verbs" (itemId=${deck!.id})`);
    expect(t.prompt()).not.toContain('nothing is saved yet');
    expect(t.answer()).toContain('Pass that itemId to make it again');
    expect(t.decks()).toEqual([deck]);
  });

  it('is found when the tutor had got the recipe itself', async () => {
    const recipe: [string, unknown] = ['get_recipe', PICKED];
    const t = await chat();
    t.script.push(
      { calls: [recipe], ask: QUESTIONS, text: '' },
      { calls: [make()], text: 'Here it is.' },
      { calls: [recipe], ask: QUESTIONS, text: '' },
      { calls: [make({ title: 'More verbs' })], text: 'Hm.' },
    );
    const { userMessage } = await t.send('I want cards');
    await t.send('Some');
    const [deck] = t.decks();
    await t.edit(userMessage.id, 'I want cards of verbs');
    await t.send('All of them');
    expect(t.prompt()).toContain(`you made "Verbs" (itemId=${deck!.id})`);
    expect(t.decks()).toEqual([deck]);

    // All in the one reply that was lost.
    const other = await chat();
    other.script.push({ calls: [recipe, make()], text: 'Here it is.' });
    await other.send('I want cards');
    const [lost] = other.decks();
    other.loseReply();
    other.script.push({ calls: [recipe], ask: QUESTIONS, text: '' });
    await other.send('Go on');
    await other.send('Some');
    expect(other.prompt()).toContain(`you made "Verbs" (itemId=${lost!.id})`);
  });

  it('is found when they pick the aid again after its reply was lost', async () => {
    const t = await chat();
    t.script.push({ calls: [make()], text: 'Here it is.' }, { ask: QUESTIONS, text: '' });
    await t.send('Make me a deck.', undefined, PICKED);
    const [deck] = t.decks();
    t.loseReply();
    await t.send('Make me a deck.', undefined, PICKED);
    await t.send('Some');
    expect(t.prompt()).toContain(`you made "Verbs" (itemId=${deck!.id})`);
  });

  it('is not what a plugin keeps for itself', async () => {
    const t = await chat();
    t.script.push({ ask: QUESTIONS, text: '' }, { text: 'Of course.' });
    await t.send('Make me a deck.', undefined, PICKED);
    const reply = { threadId: t.thread.id, turnId: 'gone' };
    t.db.items.createOwnData('decks', CONTENT, reply);
    await t.send('Go on');
    expect(t.prompt()).toContain('nothing is saved yet');
  });

  it('has a place beside something else that is made in the same chat', async () => {
    const t = await chat();
    t.script.push(
      { calls: [['save_quiz', quiz('diagnostic')]], text: 'Take it first.' },
      { ask: QUESTIONS, text: '' },
      { calls: [['timelines_make', { title: 'Rome' }]], text: 'Here it is.' },
      { text: 'Of course.' },
    );
    await t.send('Make me a deck.', undefined, PICKED);
    await t.send('Make me a timeline.', undefined, TIMELINE);
    await t.send('From 753');
    // Each with what comes next for it.
    expect(t.prompt()).toMatch(/still making this learner’s deck .* have not started it/);
    expect(t.prompt()).toContain('Ask from which year on, or call timelines_make.]');
    await t.send('What is a verb?');
    expect(t.prompt()).toContain('still making this learner’s deck');
    expect(t.prompt()).not.toContain('still making this learner’s timeline');

    // The quiz is for the deck, though the timeline was begun last.
    const quizRef = t.handIn();
    await t.send('Done');
    expect(t.prompt()).toContain('and make the deck in this reply.]\n[Leave out the cards');
    await t.send('', undefined, { quizRef });
    expect(t.prompt()).toContain('[Leave out the cards they got right.]');
  });

  it('has a quiz each, and says nothing where the plugin does not', async () => {
    const t = await chat();
    const start: [string, unknown] = ['save_quiz', quiz('diagnostic')];
    t.script.push(
      { calls: [start], text: 'Take it first.' },
      { calls: [start], text: 'This as well.' },
    );
    await t.send('Make me a deck.', undefined, PICKED);
    await t.send('Make me a timeline.', undefined, TIMELINE);
    const made = t.db.listArtifacts({ projectId: t.project.id }).map(({ skillId }) => skillId);
    expect(new Set(made)).toEqual(new Set(['decks/make', 'timelines/make']));
    for (const { id } of t.db.listArtifacts({ projectId: t.project.id })) t.handIn(id);
    await t.send('Done');
    expect(t.prompt()).toContain('make the timeline in this reply.]');
    expect(t.prompt()).not.toContain('[]');
  });

  it('goes by the aid the chat is on, where several end with the same tool', async () => {
    const t = await chat();
    t.script.push({ calls: [make()], text: 'Here it is.' });
    await t.send('Ten cards, please.', undefined, { skillId: 'decks/quick' });
    expect(t.decks()).toMatchObject([{ title: 'Verbs' }]);
    // The other one of them asks first.
    t.script.push({ ask: QUESTIONS, calls: [make({ title: 'Nouns' })], text: '' });
    await t.send('Make me a deck.', undefined, PICKED);
    expect(t.answer()).toContain('make the deck once they have answered');
    expect(t.decks()).toHaveLength(1);
  });

  it('is not there because something else of its plugin is', async () => {
    const t = await chat();
    t.script.push(
      { calls: [['save_quiz', quiz('diagnostic')]], text: 'Take it first.' },
      { calls: [['decks_set', { title: 'Latin' }]], text: 'Here it is.' },
    );
    await t.send('Make me a deck.', undefined, PICKED);
    await t.send('Make me a set.', undefined, { skillId: 'decks/set' });
    await t.send('What is a verb?');
    expect(t.prompt()).toContain('still making this learner’s deck');
    expect(t.prompt()).not.toContain('still making this learner’s set');
  });

  it('has the tutor say which of two a quiz is for', async () => {
    const t = await chat();
    const start = (more: object): [string, unknown] => [
      'save_quiz',
      { ...quiz('diagnostic'), ...more },
    ];
    await t.send('Make me a deck.', undefined, PICKED);
    await t.send('Make me a timeline.', undefined, TIMELINE);
    t.script.push({ calls: [start({ skillId: 'decks/make' })], text: 'Take it first.' });
    await t.send('A quiz for the deck first');
    expect(t.prompt()).toContain(
      'say in its skillId what it is for: decks/make for the deck, timelines/make for the timeline.]',
    );
    const [saved] = t.db.listArtifacts({ projectId: t.project.id });
    expect(saved!.skillId).toBe('decks/make');
    // Corrected, it stays that one's.
    t.script.push({ calls: [start({ artifactId: saved!.id })], text: 'Corrected.' });
    await t.send('The second question is wrong');
    expect(t.db.getArtifact(saved!.id)!.skillId).toBe('decks/make');

    // What the tutor says holds also for one that is there already.
    t.script.push(
      { calls: [make()], text: 'The deck.' },
      { calls: [start({ title: 'Again', skillId: 'decks/make' })], text: 'And one more.' },
    );
    await t.send('Without it, then');
    await t.send('A quiz to bring the deck up to date');
    const [again] = t.db
      .listArtifacts({ projectId: t.project.id })
      .filter(({ title }) => title === 'Again');
    expect(again!.skillId).toBe('decks/make');
  });

  it('makes no starting quiz of one that is corrected', async () => {
    const t = await chat();
    t.script.push({ calls: [['save_quiz', quiz('diagnostic')]], text: 'Here.' });
    await t.send('Test me');
    const [saved] = t.db.listArtifacts({ projectId: t.project.id });
    t.script.push(
      { ask: QUESTIONS, text: '' },
      ...[{}, PICKED].map((more) => ({
        calls: [
          ['save_quiz', { ...quiz('diagnostic'), ...more, artifactId: saved!.id }] as [
            string,
            unknown,
          ],
        ],
        text: 'Corrected.',
      })),
    );
    await t.send('Make me a deck.', undefined, PICKED);
    for (const words of ['The second question is wrong', 'Still']) {
      await t.send(words);
      const now = t.db.getArtifact(saved!.id);
      expect(now).toMatchObject({ payload: { mode: 'diagnostic' }, skillId: null });
    }
  });

  it('keeps a starting quiz one, whatever the tutor calls it when it corrects it', async () => {
    const t = await chat();
    t.script.push({ calls: [['save_quiz', quiz('diagnostic')]], text: 'Take it first.' });
    await t.send('Make me a deck.', undefined, PICKED);
    const [saved] = t.db.listArtifacts({ projectId: t.project.id });
    const again: [string, unknown] = ['save_quiz', { ...quiz('practice'), artifactId: saved!.id }];
    t.script.push({ calls: [again], text: 'Corrected.' });
    await t.send('The second question is wrong');
    expect(t.db.getArtifact(saved!.id)).toMatchObject({
      payload: { mode: 'diagnostic' },
      skillId: 'decks/make',
    });
    await t.send('What is a verb?');
    expect(t.prompt()).toContain('have not started it');
  });

  it('makes no starting quiz of one for something that is there', async () => {
    const t = await chat();
    const starts = () =>
      Object.fromEntries(
        t.db
          .listArtifacts({ projectId: t.project.id })
          .map(({ title, skillId }) => [title, skillId]),
      );
    const make1 = (mode: string, title: string, more: object = {}): [string, unknown] => [
      'save_quiz',
      { ...quiz(mode), title, ...more },
    ];
    t.script.push({ calls: [make()], text: 'Here it is.' });
    await t.send('Make me a deck.', undefined, PICKED);
    t.script.push({ calls: [make1('diagnostic', 'One')], text: 'A quiz on it.' });
    await t.send('Test me on it');
    expect(starts()).toEqual({ One: null });
    // Also while something else is being made, one to practise is no start of that.
    await t.send('Make me a timeline.', undefined, TIMELINE);
    t.script.push(
      { calls: [make1('practice', 'Two')], text: 'Here.' },
      { calls: [make1('practice', 'Three', TIMELINE)], text: 'And here.' },
    );
    await t.send('First let me practise');
    await t.send('Once more');
    expect(starts()).toMatchObject({ Two: null });
    await t.send('What is a verb?');
    expect(t.prompt()).toContain('Ask from which year on, or call timelines_make.]');
    t.script.push({ calls: [make1('diagnostic', 'Four')], text: 'Where you are.' });
    await t.send('Now the timeline');
    expect(starts()).toMatchObject({ Four: 'timelines/make' });
    await t.send('What is a verb?');
    expect(t.prompt()).toContain('have not started it');
  });

  it('is told of a quiz that came too late for the one it was for', async () => {
    const t = await chat();
    t.script.push(
      { calls: [['save_quiz', quiz('diagnostic')]], text: 'Take it first.' },
      { calls: [make()], text: 'Without it, then.' },
    );
    await t.send('Make me a deck.', undefined, PICKED);
    await t.send('Never mind the quiz');
    await t.send('Now one of nouns', undefined, PICKED);
    t.handIn();
    await t.send('Done');
    expect(t.prompt()).toContain('Since their last message here they finished "Where you are"');
    expect(t.prompt()).toContain('Ask what they know already, or call decks_make.]');
  });

  it('is not begun with the quiz of the one before', async () => {
    const t = await chat();
    t.script.push(
      { calls: [['save_quiz', quiz('diagnostic')]], text: 'Take it first.' },
      { calls: [make()], text: 'Here it is.' },
    );
    await t.send('Make me a deck.', undefined, PICKED);
    t.handIn();
    await t.send('Done');
    await t.send('Now one of nouns', undefined, PICKED);
    await t.send('The irregular ones');
    expect(t.prompt()).toContain('Ask what they know already, or call decks_make.]');
    expect(t.prompt()).not.toContain('Where you are');
  });

  it('leaves a quiz as it is after a starting quiz that nothing was asked for with', async () => {
    const t = await chat();
    t.script.push(
      { calls: [['save_quiz', { ...quiz('diagnostic'), ...PICKED }]], text: 'See where you are.' },
      { calls: [['save_quiz', quiz('diagnostic')]], text: 'And this.' },
    );
    await t.send('What do I know of this?');
    await t.send('Another one');
    const starts = t.db.listArtifacts({ projectId: t.project.id }).map(({ skillId }) => skillId);
    expect(new Set(starts)).toEqual(new Set(['decks/make', null]));
  });

  it('is spoken of as any quiz once the plugin is off', async () => {
    const t = await chat();
    t.script.push({ calls: [['save_quiz', quiz('diagnostic')]], text: 'Take it first.' });
    await t.send('Make me a deck.', undefined, PICKED);
    t.db.updateAppSettings({ plugins: { decks: false } });
    t.handIn();
    await t.send('Done');
    expect(t.prompt()).toContain('Since their last message here they finished "Where you are"');
  });

  it('knows which calls are of one reply', async () => {
    const t = await chat();
    t.script.push({ calls: [make(), make()], text: '' }, { calls: [make()], text: 'Done.' });
    await t.send('Make me a deck.', undefined, PICKED);
    await t.send('And one more');
    const [first, second, third] = t.calls.map(({ replyId }) => replyId);
    expect(first).toBe(second);
    expect(third).not.toBe(first);
  });

  it('has a tool that is only there once there is something to change', async () => {
    const t = await chat();
    expect(await t.offered()).toEqual(['decks_make', 'decks_set']);
    // Or what the first reply makes could only be put right by making all of it again.
    expect(await t.offered('decks/make')).toEqual(['decks_make', 'decks_change', 'decks_set']);
    expect(await t.offered('timelines/make')).toEqual(['decks_make', 'decks_set']);
    t.db.items.createOwnData('decks', CONTENT);
    expect(await t.offered()).toEqual(['decks_make', 'decks_set']);
    // Also one that is only in a note.
    const { id: notePageId } = t.db.createNotePage({ projectId: t.project.id, title: 'Latin' });
    const deck = { pluginId: 'decks', kind: 'deck', projectId: t.project.id, title: 'A' };
    t.db.items.createInNoteByTutor({ ...deck, notePageId }, { content: CONTENT });
    expect(await t.offered()).toEqual(['decks_make', 'decks_change', 'decks_set']);
  });
});
