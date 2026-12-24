import { RunAnswerSchema } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { PLAN, PLAN_QUESTIONS, quiz, QUIZ_OFFER, setup } from './testing/scripted-chat.ts';
import { QuizService } from './workflows/quiz-service.ts';

/**
 * What the tutor is told while a study plan is made over several replies, and what its tools say
 * on the way, with the recipe of its plugin, word for word in `fixtures/plan-making-told.txt`. A
 * difference there is one that was wanted, or a mistake.
 */

const TODAY = new Date('2026-01-05T09:00:00');
beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: TODAY }));
afterEach(() => void vi.useRealTimers());

const SKILL = { skillId: 'study-plan/make' };
/** By all of the tests, for the last one. */
const told: string[] = [];

async function chat() {
  const t = await setup({ hasSkills: true, hasPlans: true });
  const { db, project } = t;
  const names = new Map<string, string>();
  /** The same names for the same things in every run, and neither the day nor the recipe itself. */
  const readable = (text: string) =>
    text
      .replaceAll(/\b([a-z]+)_[0-9a-f-]{8,}\b/g, (id, kind: string) => {
        const alike = [...names.values()].filter((name) => name.startsWith(`<${kind} `)).length;
        if (!names.has(id)) names.set(id, `<${kind} ${alike + 1}>`);
        return names.get(id)!;
      })
      .replaceAll(/\[Today: [^\]]*\]/g, '[Today]')
      .replaceAll(/"updatedAt":"[^"]*"/g, '"updatedAt":"<then>"')
      .replaceAll(
        /Make a study plan with the learner, in this chat\.[\s\S]*?leaving it out\./g,
        '<the recipe>',
      );
  const quizzes = new QuizService({ db, providers: t.manager, onAttemptSaved: () => {} });
  return {
    ...t,
    quizzes,
    record: (name: string) => told.push(`=== ${name}\n${readable(t.requests.at(-1)!.prompt)}`),
    answered: (name: string) =>
      told.push(`=== ${name}\n${readable(JSON.stringify(t.answers.at(-1)!.output))}`),
    quiz: () => db.listArtifacts({ projectId: project.id, primitive: 'assessment' }).at(-1)!,
    lastId: () => t.messages().at(-1)!.id,
    /** To write in another chat of the project, where the plan is there from the start. */
    otherChat: () => {
      const { id: threadId } = db.createThread({
        projectId: project.id,
        scope: 'project',
        title: 'Other',
        resourceId: null,
        pageNum: null,
        pinned: false,
      });
      return (content: string) =>
        t.turn(() =>
          t.manager.sendMessage({ threadId, content, providerId: 'opencode', captureIds: [] }),
        );
    },
  };
}
/** Time stands still in between, and what is news goes by when it happened. */
const aMoment = () => vi.setSystemTime(Date.now() + 1000);
const MAKE: [string, unknown] = ['study_plan_make', PLAN];
/** Says itself what it is the start of, as in a chat without the recipe. */
const START: [string, unknown] = ['save_quiz', { ...quiz('diagnostic'), ...SKILL }];

describe('what the tutor is told while a plan is made', () => {
  it('after its questions, and while they talk of something else', async () => {
    const t = await chat();
    t.script.push(
      { ask: PLAN_QUESTIONS, calls: [MAKE], text: '' },
      { text: 'Of course.' },
      { calls: [MAKE], text: 'Here it is.' },
    );
    await t.send('Make me a plan.', undefined, SKILL);
    t.record('picked');
    t.answered('it makes the plan in the reply that asks');
    const answers = [['An exam or a test'], [], ['45', 'mon', 'wed']];
    await t.send('My answers', { messageId: t.lastId(), answers });
    t.record('the questions are answered');
    await t.send('What is a coset?');
    t.record('they ask something else');
    await t.send('Thanks');
    t.record('the plan is there');
  });

  it('with a quiz on the way', async () => {
    const t = await chat();
    t.script.push(
      { ask: PLAN_QUESTIONS, text: '' },
      { ask: [QUIZ_OFFER], text: '' },
      { calls: [['save_quiz', quiz('diagnostic')]], text: 'Take it first.' },
      { text: 'Of course.' },
      { text: 'Submit it first.' },
    );
    await t.send('Make me a plan.', undefined, SKILL);
    await t.send('Some of it', { messageId: t.lastId(), answers: [[], ['Some of it'], []] });
    await t.send('Yes', { messageId: t.lastId(), answers: [['Yes, make the quiz']] });
    t.answered('it makes the quiz');
    await t.send('What is a coset?');
    t.record('the quiz is untouched');
    const { id: artifactId } = t.quiz();
    const run = t.quizzes.start(t.project.id, artifactId);
    await t.send('Done');
    t.record('the quiz is begun');
    t.quizzes.submit({ runId: run.id, answers: { q1: RunAnswerSchema.parse({ unknown: true }) } });
    await t.send('Done now');
    t.record('the quiz is handed in, and they say so');
    await t.send('', undefined, { quizRef: { artifactId, runId: run.id } });
    t.record('Fairuz brings the result');
  });

  it('when the quiz is finished after the plan', async () => {
    const t = await chat();
    t.script.push(
      { calls: [['save_quiz', quiz('diagnostic')]], text: 'Take it first.' },
      { calls: [MAKE], text: 'Without it, then.' },
    );
    await t.send('Make me a plan.', undefined, SKILL);
    await t.send('Never mind the quiz');
    t.record('they would rather have the plan');
    await t.send('Thanks');
    t.record('the plan is there without the quiz');
    const run = t.quizzes.start(t.project.id, t.quiz().id);
    aMoment();
    t.quizzes.submit({ runId: run.id, answers: {} });
    await t.send('I took it after all');
    t.record('the quiz is finished late');
  });

  it('when it is made again', async () => {
    const t = await chat();
    t.script.push(
      { ask: PLAN_QUESTIONS, text: '' },
      { calls: [MAKE], text: 'Here it is.' },
      { ask: [QUIZ_OFFER], text: '' },
      { text: 'A moment.' },
    );
    await t.send('Make me a plan.', undefined, SKILL);
    const messageId = t.lastId();
    aMoment();
    const { userMessage } = await t.send('45 min', { messageId, answers: [[], [], ['45', 'mon']] });
    await t.turn(() =>
      t.manager.editMessage({
        threadId: t.thread.id,
        messageId: userMessage.id,
        content: '1 hour',
        answerRef: { messageId, answers: [[], [], ['60', 'mon']] },
        providerId: 'opencode',
      }),
    );
    t.record('an answer is changed');
    await t.send('Yes', { messageId: t.lastId(), answers: [['Yes, make the quiz']] });
    t.record('a reply later');
  });

  it('without the recipe', async () => {
    const t = await chat();
    const recipe: [string, unknown] = ['get_recipe', SKILL];
    t.script.push(
      { calls: [MAKE], text: 'Hm.' },
      { calls: [recipe], text: 'Tell me more.' },
      { calls: [MAKE], text: 'Here it is.' },
    );
    await t.send('Plan my revision');
    t.answered('no recipe yet');
    await t.send('Go on');
    await t.send('An hour a day');
    t.record('it got the recipe itself');
    t.answered('the plan is made');
  });

  it('when another is asked for in the same chat', async () => {
    const t = await chat();
    t.script.push(
      { calls: [MAKE], text: 'Here it is.' },
      { ask: PLAN_QUESTIONS, text: '' },
      { calls: [MAKE], text: 'The other one.' },
    );
    await t.send('Make me a plan.', undefined, SKILL);
    await t.send('Make me a plan.', undefined, SKILL);
    t.record('a second one is picked');
    await t.send('45 min', { messageId: t.lastId(), answers: [[], [], ['45', 'mon']] });
    t.record('the questions for the second are answered');
    await t.send('Thanks');
    t.record('both are there');
  });

  it('with a starting quiz and no recipe', async () => {
    const t = await chat();
    t.script.push({ calls: [START], text: 'See where you are.' }, { text: 'Of course.' });
    await t.send('What do I know of this already?');
    await t.send('What is a coset?');
    t.record('a starting quiz without the recipe is untouched');
    const { id: artifactId } = t.quiz();
    const run = t.quizzes.start(t.project.id, artifactId);
    aMoment();
    t.quizzes.submit({ runId: run.id, answers: {} });
    await t.send('Done');
    t.record('a starting quiz without the recipe is handed in');
    await t.send('', undefined, { quizRef: { artifactId, runId: run.id } });
    t.record('Fairuz brings the result of a starting quiz without the recipe');
  });

  it('when the recipe comes after a starting quiz', async () => {
    const t = await chat();
    t.script.push(
      { calls: [START], text: 'See where you are.' },
      { calls: [['get_recipe', SKILL]], ask: PLAN_QUESTIONS, text: 'First this.' },
    );
    await t.send('What do I know of this already?');
    const { id: artifactId } = t.quiz();
    const run = t.quizzes.start(t.project.id, artifactId);
    aMoment();
    t.quizzes.submit({ runId: run.id, answers: {} });
    aMoment();
    await t.send('', undefined, { quizRef: { artifactId, runId: run.id } });
    aMoment();
    await t.send('45 min', { messageId: t.lastId(), answers: [[], [], ['45', 'mon']] });
    t.record('the recipe came after the starting quiz');
  });

  it('when a plan is picked after a starting quiz, and picked again', async () => {
    const t = await chat();
    t.script.push({ calls: [START], text: 'See where you are.' });
    await t.send('What do I know of this already?');
    const run = t.quizzes.start(t.project.id, t.quiz().id);
    aMoment();
    t.quizzes.submit({ runId: run.id, answers: {} });
    for (const name of ['once', 'twice']) {
      aMoment();
      await t.send('Make me a plan.', undefined, SKILL);
      aMoment();
      await t.send('Go on');
      t.record(`a plan was picked after the starting quiz, ${name}`);
    }
  });

  it('when one reply changes the plan and makes a starting quiz', async () => {
    const t = await chat();
    t.script.push({ calls: [['get_recipe', SKILL], MAKE], text: 'Here it is.' });
    await t.send('Plan my revision');
    const say = t.otherChat();
    t.script.push({
      calls: [['study_plan_change', { minutesPerDay: 30 }], START],
      text: 'Changed, and here is a quiz.',
    });
    await say('Only 30 minutes, and see where I stand');
    await say('What is a coset?');
    t.record('one reply changed the plan and made a starting quiz');
  });

  it('when the recipe comes after a plan was changed', async () => {
    const t = await chat();
    t.script.push(
      { calls: [['get_recipe', SKILL], MAKE], text: 'Here it is.' },
      { calls: [['study_plan_change', { goal: 'Pass' }]], text: 'Changed.' },
    );
    await t.send('Plan my revision');
    const say = t.otherChat();
    t.script.push(
      { calls: [['get_recipe', SKILL]], ask: [QUIZ_OFFER], text: 'First this.' },
      { text: 'Of course.' },
    );
    await say('Make the goal to pass');
    await say('Plan more for me');
    await say('What is a coset?');
    t.record('the recipe came after a plan was changed');
  });

  it('when the result comes after the plan is there', async () => {
    const t = await chat();
    t.script.push(
      { calls: [START], text: 'Take it first.' },
      { calls: [MAKE], text: 'Without it, then.' },
      { text: 'Hm.' },
    );
    await t.send('Make me a plan.', undefined, SKILL);
    await t.send('Never mind the quiz');
    const { id: artifactId } = t.quiz();
    const run = t.quizzes.start(t.project.id, artifactId);
    aMoment();
    t.quizzes.submit({ runId: run.id, answers: {} });
    await t.send('', undefined, { quizRef: { artifactId, runId: run.id } });
    t.record('Fairuz brings the result after the plan was made');
  });

  it('is told the same as before', async () => {
    await expect(`${told.join('\n\n')}\n`).toMatchFileSnapshot('./fixtures/plan-making-told.txt');
  });
});
