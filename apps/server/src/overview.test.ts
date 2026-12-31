import { join } from 'node:path';
import {
  type AssessmentPayload,
  type AssessmentRun,
  AttemptSchema,
  type MessageStep,
  RunAnswerSchema,
} from '@fairuz/contracts';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { FairuzDatabase, type PageOnDay } from './db.ts';
import { marksOf, projectOverview, readingByDay } from './overview.ts';
import { createTestDir, removeTestDir } from './test-support.ts';

const dirs: string[] = [];
const databases: FairuzDatabase[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const db of databases.splice(0)) db.close();
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

function setUp() {
  const dir = createTestDir('overview-');
  dirs.push(dir);
  const db = new FairuzDatabase(join(dir, 'fairuz.sqlite'));
  databases.push(db);
  const project = db.createProject({ name: 'Heart' });
  const projectId = project.id;
  const addChat = (title: string) =>
    db.createThread({
      projectId,
      scope: 'project',
      title,
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
  const overview = () => projectOverview(db, projectId);
  return { db, projectId, addChat, overview };
}

const asks = (question: string): MessageStep => ({
  toolName: 'ask_learner',
  isError: false,
  input: { questions: [{ question }] },
});

describe('how chats ended', () => {
  it('gives what was said last, as plain text', () => {
    const { db, addChat, overview } = setUp();
    const chat = addChat('Loops');
    addChat('Nothing said yet');
    db.insertMessage({ threadId: chat.id, role: 'user', content: 'Why?' });
    db.insertMessage({
      threadId: chat.id,
      role: 'assistant',
      content: 'Because the **valve** closes.\n\n- See [p. 187](fairuz-resource:x?page=187)',
    });
    expect(overview().chats).toEqual([
      { threadId: chat.id, lastWords: 'Because the valve closes. See p. 187', question: null },
    ]);
  });

  it('keeps formulas whole, and what only looks like Markdown as it is written', () => {
    const { db, addChat, overview } = setUp();
    const chat = addChat('Loops');
    const lastWordsOf = (content: string) => {
      db.insertMessage({ threadId: chat.id, role: 'assistant', content });
      return overview().chats[0]!.lastWords;
    };
    expect(lastWordsOf('Yes, when $\\lambda$ is **negative**:\n\n$$x = 1$$\n\nSo it turns.')).toBe(
      'Yes, when $\\lambda$ is negative: So it turns.',
    );
    expect(lastWordsOf('It costs \\$5, and 2 \\* 3 is 6.')).toBe(
      'It costs \\$5, and 2 \\* 3 is 6.',
    );
    // It is cut before a formula that has no room any more.
    const long = 'word '.repeat(46);
    expect(lastWordsOf(`${long}$a + b + c + d$ and on`)).toBe(`${long.trimEnd()}…`);
    expect(lastWordsOf('字'.repeat(500))).toBe(`${'字'.repeat(240)}…`);
  });

  it('knows a question that waits, until something is written', () => {
    const { db, addChat, overview } = setUp();
    const chat = addChat('Loops');
    const reply = { threadId: chat.id, role: 'assistant' as const, content: 'So:' };
    db.insertMessage({ ...reply, steps: [asks('What happens to the **next** beat?')] });
    expect(overview().chats[0]?.question).toBe('What happens to the next beat?');
    db.insertMessage({ threadId: chat.id, role: 'user', content: 'It gets stronger' });
    expect(overview().chats[0]).toMatchObject({ question: null, lastWords: 'It gets stronger' });
  });

  it('takes no question from a mark at the end of a sentence', () => {
    const { db, addChat, overview } = setUp();
    const { id: threadId } = addChat('Loops');
    db.insertMessage({ threadId, role: 'assistant', content: 'Shall I go on?' });
    expect(overview().chats[0]?.question).toBeNull();
  });

  it('leaves other projects out', () => {
    const { db, addChat, overview } = setUp();
    const { id: threadId } = addChat('Loops');
    db.insertMessage({ threadId, role: 'user', content: 'Hello' });
    const other = db.createProject({ name: 'Rome' });
    expect(projectOverview(db, other.id).chats).toEqual([]);
    expect(overview().chats).toHaveLength(1);
  });
});

const QUIZ: AssessmentPayload = {
  mode: 'practice',
  timeLimitSeconds: null,
  instructions: '',
  items: ['a', 'b', 'c'].map((id) => ({
    id,
    kind: 'short_answer',
    prompt: `Question ${id}`,
    choices: [],
    hints: [],
    expectedAnswer: id,
  })),
};

describe('how quizzes stand', () => {
  const answer = (response: string) => RunAnswerSchema.parse({ response });

  it('says of one being taken only which questions have an answer', () => {
    const { db, projectId, overview } = setUp();
    const input = { projectId, primitive: 'assessment' as const, title: 'Quiz', payload: QUIZ };
    const { id: artifactId } = db.saveArtifact(input);
    expect(overview().quizzes).toEqual([]);
    const run = db.createAssessmentRun({ projectId, artifactId, itemIds: null });
    const [first, second] = run.items;
    db.saveAssessmentRunAnswers(run.id, { [first!.id]: answer('a'), [second!.id]: answer('no') });
    expect(overview().quizzes).toEqual([
      { artifactId, isSubmitted: false, marks: ['answered', 'answered', 'open'] },
    ]);
  });

  it('counts a question left open as missed once it is handed in', () => {
    const { db, projectId, overview } = setUp();
    const input = { projectId, primitive: 'assessment' as const, title: 'Quiz', payload: QUIZ };
    const { id: artifactId } = db.saveArtifact(input);
    const run = db.createAssessmentRun({ projectId, artifactId, itemIds: null });
    db.saveAssessmentRunAnswers(run.id, {}, 0, true);
    expect(overview().quizzes).toEqual([
      { artifactId, isSubmitted: true, marks: ['missed', 'missed', 'missed'] },
    ]);
  });
});

describe('the mark of a question that was handed in', () => {
  const run = {
    status: 'submitted',
    answers: {},
    items: ['a'].map((id) => ({ ...QUIZ.items[0]!, id, questionId: id })),
  } satisfies Pick<AssessmentRun, 'status' | 'answers' | 'items'>;
  const attempt = (more: object) =>
    AttemptSchema.parse({
      id: 'x',
      projectId: 'p',
      artifactId: 'q',
      runId: 'r',
      itemId: 'a',
      questionId: 'a',
      responseText: 'words',
      createdAt: '2026-12-26T10:00:00.000Z',
      ...more,
    });
  const byTutor = { status: 'done', method: 'tutor' };

  it.each([
    ['right', { isCorrect: true, score: 1 }],
    ['missed', { isCorrect: false, score: 0 }],
    ['partly', { isCorrect: false, score: 0.6, grading: byTutor }],
    ['missed', { isCorrect: false, score: 0.1, grading: byTutor }],
    ['answered', { isCorrect: null, score: null, grading: { ...byTutor, status: 'pending' } }],
  ])('is %s for %j', (mark, how) => {
    expect(marksOf(run, [attempt(how)])).toEqual([mark]);
  });
});

describe('what was read on which day', () => {
  const page = (pageNum: number, seconds: number, day = '2026-12-26'): PageOnDay => ({
    resourceId: 'book',
    day,
    pageNum,
    seconds,
  });

  it('is the stretch that was open longest, not from the first page to the last', () => {
    const pages = [page(1, 20), page(180, 90), page(181, 60), page(183, 200), page(410, 45)];
    expect(readingByDay(pages)).toEqual([
      { resourceId: 'book', day: '2026-12-26', from: 180, to: 183 },
    ]);
  });

  it('keeps days apart, and leaves out one on which it was only looked into', () => {
    const pages = [page(3, 100, '2026-12-24'), page(4, 20, '2026-12-25'), page(9, 61)];
    expect(readingByDay(pages).map(({ day, from }) => [day, from])).toEqual([
      ['2026-12-24', 3],
      ['2026-12-26', 9],
    ]);
  });

  it('comes from the time that pages were open', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 12), toFake: ['Date'] });
    const { db, projectId, overview } = setUp();
    const book = db.insertResource({
      projectId,
      title: 'Livy',
      sha256: 'sha',
      filePath: '/nowhere/livy.pdf',
      captureProfile: 'text_first',
      pageCount: 300,
      toc: [],
    });
    db.recordReading(book.id, 12, 90);
    db.recordReading(book.id, 13, 30);
    expect(overview().reading).toEqual([
      { resourceId: book.id, day: '2026-12-24', from: 12, to: 13 },
    ]);
  });
});
