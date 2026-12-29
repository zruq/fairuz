import {
  answersToMessage,
  asResponse,
  AskLearnerToolInputSchema,
  type AssessmentPayload,
  messageText,
  questionsAsked,
  rightChoices,
  RunAnswerSchema,
} from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { TurnStepRecorder } from './providers/turn-steps.ts';
import {
  choice,
  PLAN,
  PLAN_QUESTIONS,
  QUESTIONS,
  quiz,
  QUIZ_OFFER,
  setup as setupChat,
} from './testing/scripted-chat.ts';
import { FAIRUZ_STUDY_TOOLS } from './tools/tool-handlers.ts';
import { QuizService } from './workflows/quiz-service.ts';

describe('ask_learner', () => {
  it('returns at once, once per reply, and only in a chat', async () => {
    const { executor, project, thread } = await setupChat();
    expect(FAIRUZ_STUDY_TOOLS.filter((tool) => tool.name === 'ask_learner')).toHaveLength(1);
    const scope = { projectId: project.id, threadId: thread.id, turnId: 't1' };
    const first = await executor.execute(scope, 'ask_learner', { questions: QUESTIONS });
    expect(first).toMatchObject({ isError: false, output: { asked: 2 } });
    // Longer text that Claude writes before a tool call does not reach the learner.
    expect(first.output).toMatchObject({ note: expect.stringContaining('Write that reply now') });
    const again = await executor.execute(scope, 'ask_learner', { questions: QUESTIONS });
    expect(again.isError).toBe(true);

    executor.releaseTurnBudget('t1');
    expect((await executor.execute(scope, 'ask_learner', { questions: QUESTIONS })).isError).toBe(
      false,
    );
    const outside = { projectId: project.id };
    expect((await executor.execute(outside, 'ask_learner', { questions: QUESTIONS })).isError).toBe(
      true,
    );
  });

  it('refuses too many questions without using up the reply’s one ask', async () => {
    const { executor, project, thread } = await setupChat();
    const scope = { projectId: project.id, threadId: thread.id, turnId: 't1' };
    const five = Array.from({ length: 5 }, (_, i) => ({ question: `Question ${i}?` }));
    expect((await executor.execute(scope, 'ask_learner', { questions: five })).isError).toBe(true);
    expect((await executor.execute(scope, 'ask_learner', { questions: QUESTIONS })).isError).toBe(
      false,
    );
  });

  it('accepts the questions as JSON text and drops repeated options', () => {
    const input = AskLearnerToolInputSchema.parse({
      questions: JSON.stringify([{ question: 'Which?', options: ['A', 'A', 'B'] }]),
    });
    expect(input.questions[0]?.options).toEqual(['A', 'B']);
  });

  it('keeps the questions of a very long turn', () => {
    const rec = new TurnStepRecorder();
    const base = { sessionId: 's', turnId: 't', sequence: 0, timestamp: 'now' };
    for (let i = 0; i < 60; i++) {
      rec.push({ ...base, kind: 'tool.call', callId: `${i}`, toolName: 'search_pages', input: {} });
    }
    rec.push({
      ...base,
      kind: 'tool.call',
      callId: 'ask',
      toolName: 'mcp__fairuz__ask_learner',
      input: { questions: QUESTIONS },
    });
    expect(questionsAsked(rec.list())).toHaveLength(2);
  });
});

describe('answering the tutor’s questions', () => {
  it('saves a reply that is only questions, and links the answers to it', async () => {
    const t = await setupChat();
    t.script.push({ ask: QUESTIONS, text: '' }, { text: 'Here is your plan.' });
    await t.send('Plan my revision');
    const reply = t.messages().at(-1)!;
    expect(reply).toMatchObject({ role: 'assistant', content: '' });
    const questions = questionsAsked(reply.steps);
    expect(questions.map((q) => q.question)).toEqual(QUESTIONS.map((q) => q.question));

    const answers = [['2027-01-14'], []];
    const content = answersToMessage(questions, answers);
    expect(content).toBe('When is the exam?\n2027-01-14');
    const sent = await t.send(content, { messageId: reply.id, answers });
    expect(sent.userMessage.answerRef).toEqual({ messageId: reply.id, answers });

    // Providers that keep no session of their own still see what was asked.
    const request = t.requests.at(-1)!;
    expect(request.history.at(-1)).toEqual({ role: 'assistant', content: messageText(reply) });
    expect(messageText(reply)).toContain('How long can you study? (30 min / 1 hour)');
    expect(request.prompt).toContain('answers the questions you asked');
    expect(request.prompt).toContain('- "When is the exam?": date 2027-01-14\n');
    expect(request.prompt).toContain('- "How long can you study?": left blank');
  });

  it('saves a reply that is only a plot for the learner, and none with a plot nobody sees', async () => {
    let showsPictures = true;
    const t = await setupChat({
      adapter: {
        startTurn: ({ turnId }, { onEvent }) => {
          const base = { sessionId: 's', turnId, timestamp: '', callId: 'a' };
          const toolName = 'run_python_sandbox';
          const ran = { claim: 'A line', code: '', stdout: '', stderr: '', passed: true };
          const pictures = [{ drawingId: 'drw_1', width: 9, height: 9 }];
          const output = { ...ran, durationMs: 1, pictures, showsPictures };
          onEvent({ ...base, sequence: 1, kind: 'tool.call', toolName, input: {} });
          onEvent({ ...base, sequence: 2, kind: 'tool.result', output, isError: false });
          const done = Promise.resolve({ finalText: '', stopReason: 'end_turn' });
          return Promise.resolve({ turnId, done, cancel: () => Promise.resolve() });
        },
      },
    });
    await t.send('Plot a line');
    expect(t.messages().at(-1)).toMatchObject({
      role: 'assistant',
      content: '',
      drawingIds: ['drw_1'],
    });
    showsPictures = false;
    await t.send('And another');
    expect(t.messages().at(-1)).toMatchObject({ role: 'user' });
  });

  it('saves a reply that is only a line to remember, and never sends an empty one on', async () => {
    const t = await setupChat();
    const offer = { line: 'Start with an example.', where: 'project' };
    t.script.push({ calls: [['suggest_to_remember', offer]], text: '' }, { text: 'An example.' });
    await t.send('I always need an example first');
    expect(t.messages().at(-1)).toMatchObject({ role: 'assistant', content: '' });
    await t.send('What is a coset?');
    expect(t.requests[1]!.history.map(({ role }) => role)).toEqual(['user', 'assistant']);
    expect(t.requests[1]!.history[1]!.content).toContain('wrote nothing');
  });

  it('keeps a message that does not fit the last reply’s questions as an ordinary one', async () => {
    const t = await setupChat();
    t.script.push({ ask: QUESTIONS, text: 'Two questions.' }, { text: 'Fine.' }, { text: 'OK.' });
    await t.send('Plan my revision');
    const reply = t.messages().at(-1)!;
    const wrongCount = await t.send('1 hour', { messageId: reply.id, answers: [['1 hour']] });
    expect(wrongCount.userMessage.answerRef).toBeNull();
    // By now another message has followed the questions.
    const late = await t.send('1 hour', { messageId: reply.id, answers: [[], ['1 hour']] });
    expect(late.userMessage.answerRef).toBeNull();
    expect(t.requests.at(-1)!.prompt).not.toContain('answers the questions you asked');
  });

  it('changes an answer in place, and keeps it when the reply is regenerated', async () => {
    const t = await setupChat();
    t.script.push({ ask: [QUESTIONS[1]], text: 'One question.' });
    await t.send('Plan my revision');
    const reply = t.messages().at(-1)!;
    const first = await t.send('30 min', { messageId: reply.id, answers: [['30 min']] });

    const changed = { messageId: reply.id, answers: [['1 hour']] };
    await t.turn(() =>
      t.manager.editMessage({
        threadId: t.thread.id,
        messageId: first.userMessage.id,
        content: '1 hour',
        answerRef: changed,
        providerId: 'opencode',
      }),
    );
    expect(t.messages()).toHaveLength(4);
    expect(t.messages()[2]).toMatchObject({ content: '1 hour', answerRef: changed });

    await t.turn(() =>
      t.manager.regenerateReply({
        threadId: t.thread.id,
        messageId: t.messages().at(-1)!.id,
        providerId: 'opencode',
      }),
    );
    expect(t.messages()[2]?.answerRef).toEqual(changed);
  });

  it('does not save the questions of a reply the learner stopped', async () => {
    const t = await setupChat();
    t.script.push({ ask: QUESTIONS, text: '', stopReason: 'cancelled' });
    await t.manager.sendMessage({
      threadId: t.thread.id,
      content: 'Plan my revision',
      providerId: 'opencode',
      captureIds: [],
    });
    await t.manager.shutdown();
    expect(t.messages()).toHaveLength(1);
  });
});

describe('making a study plan over several turns', () => {
  /** With the study aid, whose recipe a first plan needs. */
  const PICKED = { skillId: 'study-plan/make' };
  const setup = () => setupChat({ hasSkills: true, hasPlans: true });
  /** Under the id that it is told, as in `leftByEarlierTry`. */
  const again = (
    id: string,
    minutesPerDay: number,
  ): { calls: [string, unknown][]; text: string } => ({
    calls: [['study_plan_make', { ...PLAN, itemId: id, minutesPerDay }]],
    text: 'Here it is again.',
  });
  const plans = (t: Awaited<ReturnType<typeof setup>>) =>
    t.db.items.list(t.project.id).map(({ id }) => ({
      id,
      ...(JSON.parse(t.db.items.saved(id).data!) as { minutesPerDay: number }),
    }));

  it('tells the tutor the exact answers and that the plan is still to be made', async () => {
    const t = await setup();
    t.script.push({ ask: PLAN_QUESTIONS, text: '' }, { text: 'Hm.' }, { text: 'Still here.' });
    await t.send('Plan my revision', undefined, PICKED);
    const reply = t.messages().at(-1)!;
    const answers = [['An exam or a test'], [], ['45', 'mon', 'wed', 'not in January']];
    await t.send('My answers', { messageId: reply.id, answers });
    const { prompt } = t.requests.at(-1)!;
    expect(prompt).toContain('- "What for?": "An exam or a test"; date not known yet');
    expect(prompt).toContain('- "Studied before?": left blank');
    expect(prompt).toContain('"not in January"; minutesPerDay 45; weekdays mon, wed');
    expect(prompt).toContain('still making this learner’s study plan');

    // A turn later the answers are still there for a provider that keeps no session.
    await t.send('Go on');
    const next = t.requests.at(-1)!;
    expect(next.history.at(-2)?.content).toContain('minutesPerDay 45');
    expect(next.prompt).toContain('still making this learner’s study plan');
  });

  it('does not make the plan in the reply that asks', async () => {
    const t = await setup();
    t.script.push({ ask: PLAN_QUESTIONS, calls: [['study_plan_make', PLAN]], text: '' });
    await t.send('Plan my revision', undefined, PICKED);
    expect(plans(t)).toHaveLength(0);
    expect(questionsAsked(t.messages().at(-1)!.steps)).toHaveLength(3);
  });

  it('redoes the plan when an answer it was made from is changed', async () => {
    const t = await setup();
    t.script.push(
      { ask: PLAN_QUESTIONS, text: '' },
      { calls: [['study_plan_make', PLAN]], text: 'Here it is.' },
    );
    await t.send('Plan my revision', undefined, PICKED);
    const messageId = t.messages().at(-1)!.id;
    const sent = await t.send('45 min', { messageId, answers: [[], [], ['45', 'mon']] });
    const [first] = plans(t);
    t.script.push(again(first!.id, 90), { text: 'Sure.' });
    await t.turn(() =>
      t.manager.editMessage({
        threadId: t.thread.id,
        messageId: sent.userMessage.id,
        content: '1 hr 30 min',
        answerRef: { messageId, answers: [[], [], ['90', 'mon']] },
        providerId: 'opencode',
      }),
    );
    expect(plans(t)).toMatchObject([{ id: first?.id, minutesPerDay: 90 }]);

    await t.send('Thanks');
    expect(t.requests.at(-1)!.prompt).not.toContain('still making this learner’s study plan');
  });

  it('makes the quiz before a plan a starting quiz, and brings its result back', async () => {
    const t = await setup();
    t.script.push(
      { ask: PLAN_QUESTIONS, text: '' },
      { ask: [QUIZ_OFFER], text: 'It would show what stayed.' },
      { calls: [['save_quiz', quiz('diagnostic')]], text: 'Take this first.' },
      { text: 'Here is your plan.' },
    );
    await t.send('Plan my revision', undefined, PICKED);
    const questions = t.messages().at(-1)!.id;
    await t.send('Some of it', { messageId: questions, answers: [[], ['Some of it'], []] });
    expect(t.requests.at(-1)!.prompt).toContain('offer the quiz with ask_learner');
    const offer = t.messages().at(-1)!.id;
    await t.send('Yes', { messageId: offer, answers: [['Yes, make the quiz']] });
    const [saved] = t.db.listArtifacts({ projectId: t.project.id });
    if (saved?.primitive !== 'assessment') throw new Error('No quiz was saved');
    expect(saved).toMatchObject({ skillId: 'study-plan/make', payload: { mode: 'diagnostic' } });
    expect(saved.payload.items.map((i) => i.hints)).toEqual([[], []]);

    const quizzes = new QuizService({ db: t.db, providers: t.manager, onAttemptSaved: () => {} });
    const run = quizzes.start(t.project.id, saved.id);
    const blank = RunAnswerSchema.parse({ unknown: true });
    const result = quizzes.submit({ runId: run.id, answers: { q1: blank } });
    expect(result).toMatchObject({ threadId: t.thread.id, run: { status: 'submitted' } });

    // Not knowing yet is where the plan starts, not a mistake to come back to.
    const scope = { projectId: t.project.id };
    const weak = await t.executor.execute(scope, 'get_weak_spots', {});
    expect(JSON.stringify(weak.output)).not.toContain('Question q1?');
    const read = await t.executor.execute(scope, 'get_quiz_results', { artifactId: saved.id });
    expect(JSON.stringify(read.output)).toContain('saidIDontKnowYet');

    await t.turn(() =>
      t.manager.sendMessage({
        threadId: t.thread.id,
        content: 'Make my study plan.',
        providerId: 'opencode',
        captureIds: [],
        quizRef: { artifactId: saved.id, runId: run.id },
      }),
    );
    expect(t.requests.at(-1)!.prompt).toContain('This is the starting quiz for their study plan');
  });

  it('redoes the plan after a quiz that was first turned down', async () => {
    const t = await setup();
    t.script.push(
      { ask: PLAN_QUESTIONS, text: '' },
      { ask: [QUIZ_OFFER], text: '' },
      { calls: [['study_plan_make', PLAN]], text: 'Here it is.' },
      { calls: [['save_quiz', quiz('diagnostic')]], text: 'Take it whenever you like.' },
    );
    await t.send('Plan my revision', undefined, PICKED);
    await t.send('Some of it');
    const messageId = t.messages().at(-1)!.id;
    const sent = await t.send('No', { messageId, answers: [['No, make the plan now']] });
    const [first] = plans(t);
    await t.turn(() =>
      t.manager.editMessage({
        threadId: t.thread.id,
        messageId: sent.userMessage.id,
        content: 'Yes',
        answerRef: { messageId, answers: [['Yes, make the quiz']] },
        providerId: 'opencode',
      }),
    );
    t.script.push(again(first!.id, 90));
    await t.send('Done');
    expect(t.requests.at(-1)!.prompt).toContain(`itemId=${first?.id}`);
    expect(plans(t)).toMatchObject([{ id: first?.id, minutesPerDay: 90 }]);
  });

  it('goes on from the quiz whenever the learner comes back, without a button', async () => {
    const t = await setup();
    t.script.push(
      { text: 'Tell me more.' },
      { calls: [['save_quiz', quiz('diagnostic')]], text: 'Take it whenever you like.' },
      { text: 'A subgroup is…' },
      { text: 'Submit it first.' },
      { calls: [['study_plan_make', PLAN]], text: 'Here is your plan.' },
    );
    const prompt = () => t.requests.at(-1)!.prompt;
    await t.send('I need a plan', undefined, PICKED);
    // Asked for in passing, without the card and its questions.
    await t.send('Quiz me first to see where I stand');
    const [saved] = t.db.listArtifacts({ projectId: t.project.id });
    await t.send('What is a subgroup?');
    expect(prompt()).toContain('have not started it');

    const quizzes = new QuizService({ db: t.db, providers: t.manager, onAttemptSaved: () => {} });
    const run = quizzes.start(t.project.id, saved!.id);
    await t.send('Done');
    expect(prompt()).toContain('started but not submitted it');

    quizzes.submit({ runId: run.id, answers: {} });
    await t.send('Done now');
    expect(prompt()).toContain(`get_quiz_results (runId=${run.id})`);
    expect(prompt()).toContain('Every question on it right');

    await t.send('Thanks');
    expect(prompt()).not.toContain('starting quiz');
  });

  it('hears of any quiz of the chat that was finished since, and only once', async () => {
    const t = await setup();
    t.script.push({ calls: [['save_quiz', quiz('practice')]], text: 'Have a go.' });
    const prompt = () => t.requests.at(-1)!.prompt;
    await t.send('Practise with me');
    const [saved] = t.db.listArtifacts({ projectId: t.project.id });
    const quizzes = new QuizService({ db: t.db, providers: t.manager, onAttemptSaved: () => {} });
    const run = quizzes.start(t.project.id, saved!.id);
    // Not while it is taken: nothing is said about its answers.
    await t.send('What is a coset?');
    expect(prompt()).not.toContain('they finished');

    // Nobody does two of these in the same millisecond.
    const aMoment = () => new Promise((resolve) => setTimeout(resolve, 3));
    await aMoment();
    const [first] = (saved!.payload as AssessmentPayload).items;
    const answers = { q1: RunAnswerSchema.parse({ response: asResponse(rightChoices(first!)) }) };
    quizzes.submit({ runId: run.id, answers });
    await aMoment();
    await t.send('And an ideal?');
    expect(prompt()).toContain(`runId=${run.id}, 1 of 2 right`);
    expect(prompt()).toContain('log_mistake');
    await t.send('Thanks');
    expect(prompt()).not.toContain('they finished');

    // Handed in while the tutor was still replying to the last one.
    const during = quizzes.start(t.project.id, saved!.id);
    quizzes.submit({ runId: during.id, answers: {} });
    const asked = t.messages().findLast(({ role }) => role === 'user')!;
    const at = new Date(Date.parse(asked.createdAt) + 1).toISOString();
    t.db.db.prepare('UPDATE assessment_runs SET submitted_at = ? WHERE id = ?').run(at, during.id);
    await t.send('And a field?');
    expect(prompt()).toContain(`runId=${during.id}`);

    // A message that brings the result says it itself.
    const again = quizzes.start(t.project.id, saved!.id);
    quizzes.submit({ runId: again.id, answers: {} });
    await t.turn(() =>
      t.manager.sendMessage({
        threadId: t.thread.id,
        content: 'Can we go over it?',
        providerId: 'opencode',
        captureIds: [],
        quizRef: { artifactId: saved!.id, runId: again.id },
      }),
    );
    expect(prompt()).toContain('The run is finished');
    expect(prompt()).not.toContain('they finished');
  });

  it('makes the plan over when the app closed before the reply was saved', async () => {
    const t = await setup();
    t.script.push(
      { ask: PLAN_QUESTIONS, text: '' },
      { calls: [['study_plan_make', PLAN]], text: 'Here it is.' },
    );
    await t.send('Plan my revision', undefined, PICKED);
    const messageId = t.messages().at(-1)!.id;
    await t.send('45 min', { messageId, answers: [[], [], ['45', 'mon']] });
    const [first] = plans(t);
    t.script.push({ text: 'Lost too.' }, again(first!.id, 50), again(first!.id, 90));
    /** The plan is saved as it is made, the reply once it is complete. */
    const loseReply = () =>
      t.db.db.prepare('DELETE FROM messages WHERE id = ?').run(t.messages().at(-1)!.id);

    loseReply();
    expect(t.messages().at(-1)!.role).toBe('user');
    const retry = () =>
      t.turn(() => t.manager.retryTurn({ threadId: t.thread.id, providerId: 'opencode' }));
    // Also after a retry that got nowhere.
    await retry();
    expect(t.requests.at(-1)!.prompt).toContain(`itemId=${first?.id}`);
    loseReply();
    await retry();
    expect(plans(t)).toMatchObject([{ id: first?.id, minutesPerDay: 50 }]);
    expect(t.requests.at(-1)!.prompt).toContain(`itemId=${first?.id}`);

    loseReply();
    await t.send('Are you there?');
    expect(plans(t)).toMatchObject([{ id: first?.id, minutesPerDay: 90 }]);
    await t.send('Thanks');
    expect(t.requests.at(-1)!.prompt).not.toContain('from an earlier try');
  });

  it('tells the tutor which plan it is making again', async () => {
    const t = await setup();
    t.script.push(
      { ask: PLAN_QUESTIONS, text: '' },
      { calls: [['study_plan_make', PLAN]], text: 'Here it is.' },
    );
    await t.send('Plan my revision', undefined, PICKED);
    const messageId = t.messages().at(-1)!.id;
    const sent = await t.send('45 min', { messageId, answers: [[], [], ['45', 'mon']] });
    const [plan] = plans(t);
    t.script.push(again(plan!.id, 60));
    await t.turn(() =>
      t.manager.editMessage({
        threadId: t.thread.id,
        messageId: sent.userMessage.id,
        content: '1 hour',
        answerRef: { messageId, answers: [[], [], ['60', 'mon']] },
        providerId: 'opencode',
      }),
    );
    const { prompt } = t.requests.at(-1)!;
    expect(prompt).toContain('the one that is saved is from an earlier try');
    expect(prompt).toContain(`you made "Groups" (itemId=${plan!.id})`);
    expect(prompt).not.toContain('nothing is saved yet');
    expect(plans(t)).toMatchObject([{ id: plan!.id }]);
  });

  it('is not making a plan any more after one was changed instead', async () => {
    const t = await setup();
    await t.executor.execute({ projectId: t.project.id }, 'study_plan_make', PLAN);
    const time = { question: 'When can you study now?', kind: 'study_time' };
    const update = ['study_plan_change', { minutesPerDay: 90 }] as [string, unknown];
    t.script.push(
      { ask: PLAN_QUESTIONS, text: '' },
      { calls: [update], text: 'I changed the plan you have.' },
      { ask: [time], text: '' },
    );
    const prompt = () => t.requests.at(-1)!.prompt;
    await t.send('Plan my revision', undefined, PICKED);
    await t.send('More time');
    await t.send('I have less time after all');
    expect(prompt()).not.toContain('still making this learner’s study plan');
    await t.send('20 minutes');
    expect(prompt()).not.toContain('still making this learner’s study plan');
    // A quiz asked for now is an ordinary one, not the start of a plan.
    t.script.push({ calls: [['save_quiz', quiz('diagnostic')]], text: 'Here is a quiz.' });
    await t.send('Test me');
    const saved = t.db
      .listArtifacts({ projectId: t.project.id })
      .find((a) => a.primitive === 'assessment');
    expect(saved).toMatchObject({ skillId: null, payload: { mode: 'diagnostic' } });
  });

  it('makes a starting quiz for a plan that is already there', async () => {
    const t = await setup();
    t.script.push(
      { calls: [['study_plan_make', PLAN]], text: 'Here it is.' },
      { calls: [['save_quiz', { ...quiz('diagnostic'), ...PICKED }]], text: 'Take it any time.' },
      { text: 'You are welcome.' },
      { text: 'Updated.' },
    );
    const prompt = () => t.requests.at(-1)!.prompt;
    await t.send('Plan my revision', undefined, PICKED);
    await t.send('Quiz me to see where I stand');
    const saved = t.db
      .listArtifacts({ projectId: t.project.id })
      .find((a) => a.primitive === 'assessment');
    await t.send('Thanks');
    expect(prompt()).not.toContain('still making this learner’s study plan');
    const quizzes = new QuizService({ db: t.db, providers: t.manager, onAttemptSaved: () => {} });
    const run = quizzes.start(t.project.id, saved!.id);
    await new Promise((done) => setTimeout(done, 5));
    quizzes.submit({ runId: run.id, answers: {} });
    await t.send('Done');
    expect(prompt()).toContain('after you made the study plan without it');
  });

  it('says once that the quiz was finished after a plan made without it', async () => {
    const t = await setup();
    t.script.push(
      { calls: [['save_quiz', quiz('diagnostic')]], text: 'Take it whenever you like.' },
      { calls: [['study_plan_make', PLAN]], text: 'Without it, then.' },
      { text: 'Fine.' },
      { text: 'Updated.' },
    );
    const prompt = () => t.requests.at(-1)!.prompt;
    await t.send('Quiz me, then make a plan', undefined, PICKED);
    await t.send('Never mind the quiz');
    const [saved] = t.db
      .listArtifacts({ projectId: t.project.id })
      .filter((a) => a.primitive === 'assessment');
    const quizzes = new QuizService({ db: t.db, providers: t.manager, onAttemptSaved: () => {} });
    const run = quizzes.start(t.project.id, saved!.id);
    await t.send('What is a subgroup?');
    expect(prompt()).not.toContain('starting quiz');
    await new Promise((done) => setTimeout(done, 5));
    quizzes.submit({ runId: run.id, answers: {} });
    await t.send('I took the quiz after all');
    expect(prompt()).toContain('after you made the study plan without it');
    await t.send('Thanks');
    expect(prompt()).not.toContain('after you made the study plan without it');
  });

  it('takes as many questions as the tutor needs, as long as each can be marked', async () => {
    const { db, executor, project } = await setup();
    const save = async (input: unknown) =>
      (await executor.execute({ projectId: project.id }, 'save_quiz', input)).isError;
    const written = {
      ...choice('w'),
      kind: 'free_response',
      choices: [],
    };
    const noneRight = [{ text: 'Yes' }, { text: 'No' }];
    expect(await save(quiz('diagnostic', [choice('q1', { choices: noneRight })]))).toBe(true);
    expect(await save(quiz('diagnostic', [written]))).toBe(true);
    expect(await save(quiz('diagnostic', []))).toBe(true);

    const many = Array.from({ length: 24 }, (_, i) => choice(`q${i}`));
    // Tutors often write the rubric as a list.
    const rubric = ['Names the identity', 'Checks closure'];
    expect(await save(quiz('diagnostic', [...many, { ...written, rubric }]))).toBe(false);
    const [saved] = db.listArtifacts({ projectId: project.id });
    if (saved?.primitive !== 'assessment') throw new Error('No quiz was saved');
    expect(saved.payload.items).toHaveLength(25);
    expect(saved.payload.items.at(-1)?.rubric).toBe('- Names the identity\n- Checks closure');
    expect(saved.payload.items.every((i) => i.hints.length === 0)).toBe(true);
    // Nobody sees the hints of a timed one either.
    expect(await save({ ...quiz('timed'), title: 'Exam' })).toBe(false);
    const exam = db.listArtifacts({ projectId: project.id }).find((a) => a.title === 'Exam');
    expect(exam).toMatchObject({ payload: { items: [{ hints: [] }, { hints: [] }] } });
    // One for practice keeps its hints, and can have a question that nothing is written down for.
    expect(await save({ ...quiz('practice', [choice('q1'), written]), title: 'More' })).toBe(false);
    const practice = db.listArtifacts({ projectId: project.id }).find((a) => a.title === 'More');
    expect(practice).toMatchObject({ payload: { items: [{ hints: ['Think about it.'] }, {}] } });
  });
});
