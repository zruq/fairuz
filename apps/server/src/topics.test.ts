import { AssessmentItemSchema, mergedInResult, type Topic } from '@fairuz/contracts';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { knownTopics } from './learning/known-topics.ts';
import { topicKey } from './learning/topics.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { createTestDir, removeTestDir } from './test-support.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';

const dirs: string[] = [];
const databases: FairuzDatabase[] = [];
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

function setUp() {
  const dir = createTestDir('topics-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = new FairuzDatabase(paths.dbPath);
  databases.push(db);
  const project = db.createProject({ name: 'Algebra' });
  const changed: string[] = [];
  const tools = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile: new ProfileService(paths.profilePath),
    onTopicsChanged: (projectId) => changed.push(projectId),
  });
  const call = (name: string, input: object) =>
    tools.execute({ projectId: project.id }, name, input);
  const names = () =>
    db.topics
      .list(project.id)
      .map(({ name, otherNames }: Topic) => [name, ...otherNames.map((other) => other.name)]);
  const id = (name: string) => db.topics.idOf(project.id, name);
  return { db, project, changed, tools, call, names, id };
}

describe('topicKey', () => {
  it.each([
    ['Quotient Groups', ' quotient  groups.'],
    ['Théorème', 'theoreme'],
    ['الزُّمَر', 'الزمر'],
    ['Cauchy–Schwarz', 'cauchy-schwarz'],
    ['Straße', 'STRASSE'],
    ["Newton's second law", 'Newton’s second law'],
    ['Théorème d’Euler', 'theoreme d`Euler'],
    ['‘Quotient groups’', 'Quotient groups'],
    ['Supply – demand', 'supply-demand'],
    ['f′', "f'"],
    ['f″', "f''"],
    ['Limits at 0−', 'limits at 0-'],
  ])('is the same for %s and %s', (a, b) => {
    expect(topicKey(a)).toBe(topicKey(b));
  });

  it.each([
    ['C', 'C++'],
    ['C', 'C#'],
    ['+', '-'],
    ['P = NP', 'P ≠ NP'],
    ['f', "f'"],
    ['ℓ^p spaces', 'L^p spaces'],
    ['Limits at 0-', 'Limits at 0'],
    ['Limits at -1', 'Limits at 1'],
    ['Limits at 0- and 0+', 'Limits at 0 and 0+'],
    ['Spin −1/2', 'Spin 1/2'],
    ['की', 'का'],
    ['が', 'か'],
  ])('is not the same for %s and %s', (a, b) => {
    expect(topicKey(a)).not.toBe(topicKey(b));
  });
});

describe('topics', () => {
  it('merges names, and takes them apart again exactly as they were', () => {
    const { db, project, names, id } = setUp();
    const merge = (topic: string, into: string) => db.topics.merge(project.id, id(topic), id(into));
    merge('Groupes quotients', 'Factor groups');
    // By any of its names, it is the topic that moves.
    const merged = merge('Groupes quotients', 'Quotient groups');
    expect(merged).toMatchObject({ name: 'Factor groups', into: 'Quotient groups' });
    expect(names()).toEqual([['Quotient groups', 'Factor groups', 'Groupes quotients']]);
    // They are one already: it says by which merge, so that it can be taken back.
    expect(merge('Quotient groups', 'Factor groups')).toEqual(merged);
    expect(merge('Quotient groups', 'quotient groups')).toBeNull();
    db.topics.separate(project.id, merged!.topicId);
    expect(names()).toEqual([['Factor groups', 'Groupes quotients'], ['Quotient groups']]);
  });

  it('takes merges back in any order, whatever was merged in between', () => {
    const { db, project, names, id } = setUp();
    const merge = (topic: string, into: string) =>
      db.topics.merge(project.id, id(topic), id(into))!;
    const undo = ({ topicId }: { topicId: string }) => db.topics.separate(project.id, topicId);
    const first = merge('A', 'B');
    const second = merge('B', 'C');
    expect(names()).toEqual([['C', 'A', 'B']]);
    undo(first);
    merge('D', 'A');
    undo(second);
    expect(names()).toEqual([['A', 'D'], ['B'], ['C']]);
    // Undone, and done again: under the name it was under.
    const redo = ({ topicId, intoId }: { topicId: string; intoId: string }) =>
      db.topics.merge(project.id, topicId, intoId)!;
    redo(second);
    undo(redo(first));
    redo(first);
    expect(names()).toEqual([['C', 'A', 'B', 'D']]);
    undo(second);
    expect(names()).toEqual([['B', 'A', 'D'], ['C']]);
  });

  it('names the same merge when it is asked for twice', () => {
    const { db, project, id } = setUp();
    const merge = (a: string, b: string) => db.topics.merge(project.id, id(a), id(b));
    merge('Groupes quotients', 'Factor groups');
    const merged = merge('Groupes quotients', 'Quotient groups');
    expect(merged?.name).toBe('Factor groups');
    expect(merge('Groupes quotients', 'Quotient groups')).toEqual(merged);
  });

  it('says by which merge two names are one, so that taking it back parts them', () => {
    const { db } = setUp();
    const NAMES = ['A', 'B', 'C', 'D'];
    // A chain with a branch: A and D into B, B into C.
    for (const [topic, into] of NAMES.flatMap((a) => NAMES.map((b) => [a, b] as const))) {
      const { id: projectId } = db.createProject({ name: `${topic} and ${into}` });
      const id = (name: string) => db.topics.idOf(projectId, name);
      const merge = (a: string, b: string) => db.topics.merge(projectId, id(a), id(b));
      const groups = () =>
        db.topics.list(projectId).map((t) => [t.name, ...t.otherNames.map((other) => other.name)]);
      merge('A', 'B');
      merge('D', 'B');
      merge('B', 'C');
      const before = groups();
      const by = merge(topic, into);
      expect(groups()).toEqual(before);
      if (topic === into) {
        expect(by).toBeNull();
        continue;
      }
      db.topics.separate(projectId, by!.topicId);
      const together = groups().find((group) => group.includes(topic))!;
      expect(together, `${topic} and ${into}`).not.toContain(into);
      db.topics.merge(projectId, by!.topicId, by!.intoId);
      expect(groups()).toEqual(before);
    }
  });

  it('keeps the topics of projects apart', () => {
    const { db, project, id } = setUp();
    const other = db.createProject({ name: 'Rings' });
    const theirs = db.topics.idOf(other.id, 'Ideals');
    expect(theirs).not.toBe(id('Ideals'));
    expect(() => db.topics.merge(project.id, theirs, id('Ideals'))).toThrow(/not found/i);
    db.topics.merge(other.id, theirs, db.topics.idOf(other.id, 'Rings'));
    db.topics.separate(project.id, theirs);
    expect(db.topics.list(other.id)).toHaveLength(1);
  });

  it('names a question by what its topic is called now', () => {
    const { db, project, id } = setUp();
    const item = AssessmentItemSchema.parse({ id: 'q1', kind: 'short_answer', prompt: 'What?' });
    const asked = db.questions.keep(project.id, item);
    // It can get a topic later, and then keeps it.
    db.questions.keep(project.id, { ...item, topic: 'Factor groups' });
    db.questions.keep(project.id, { ...item, topic: 'Rings' });
    expect(db.questions.get(asked)?.topic).toBe('Factor groups');
    db.topics.merge(project.id, id('Factor groups'), id('Quotient groups'));
    expect(db.questions.get(asked)?.topic).toBe('Quotient groups');
  });

  it('tells the tutor which names of a quiz are new, and lets it merge them', async () => {
    const { db, project, changed, tools, call, names, id } = setUp();
    const quiz = (topics: string[]) => ({
      title: 'Quiz',
      items: topics.map((topic, i) => ({
        id: `q${i}`,
        kind: 'short_answer',
        prompt: topic,
        topic,
      })),
    });
    const isOffered = async () =>
      (await tools.toolsFor({ projectId: project.id })).some(({ name }) => name === 'merge_topics');
    expect(await isOffered()).toBe(false);
    // Nothing to compare the first ones with.
    expect((await call('save_quiz', quiz(['Kernels']))).output).not.toHaveProperty('newTopics');
    id('Quotient groups');
    expect(await isOffered()).toBe(true);
    const saved = await call('save_quiz', quiz(['Factor groups', 'quotient groups']));
    expect(saved.output).toMatchObject({
      newTopics: ['Factor groups'],
      topicsInUse: ['Quotient groups'],
    });

    // Merged right away, before anyone was asked about it.
    const early = await call('merge_topics', { topic: 'Factor groups', into: 'Quotient groups' });
    const { merged: first } = mergedInResult('merge_topics', early.output);
    expect(names()).toEqual([['Quotient groups', 'Factor groups']]);
    db.topics.separate(project.id, first!.topicId);

    // Also when someone is taking the quiz, and is asked the new questions right away.
    const { artifactId } = saved.output as { artifactId: string };
    db.createAssessmentRun({ projectId: project.id, artifactId, itemIds: null });
    const again = await call('save_quiz', { ...quiz(['Cosets']), artifactId });
    expect(again.output).toMatchObject({ newTopics: ['Cosets'] });

    const merge = { topic: 'Factor groups', into: 'quotient groups' };
    const { output } = await call('merge_topics', merge);
    expect(names()).toEqual([['Cosets'], ['Quotient groups', 'Factor groups']]);
    expect(changed).toEqual([project.id, project.id]);
    const { merged } = mergedInResult('merge_topics', output);
    expect(merged).toMatchObject({ name: 'Factor groups', into: 'Quotient groups' });
    // Once more, as in a reply that is written again.
    expect(mergedInResult('merge_topics', (await call('merge_topics', merge)).output)).toEqual({
      merged,
    });
    // A name that is not there is not made up.
    const wrong = await call('merge_topics', { topic: 'Factor group', into: 'Quotient groups' });
    expect(wrong.isError).toBe(true);
    db.topics.separate(project.id, merged!.topicId);
    expect(names()).toEqual([['Cosets'], ['Factor groups'], ['Quotient groups']]);
  });

  it('knows what the learner did on an idea, by any name of it', async () => {
    const { db, project, call, id } = setUp();
    const saved = await call('save_quiz', {
      title: 'Quiz',
      items: ['Eigenvalues', 'Eigenvalues', 'Kernels'].map((topic, i) => ({
        id: `q${i}`,
        kind: 'short_answer',
        prompt: `${topic} ${i}`,
        rubric: 'Right.',
        topic,
      })),
    });
    const { artifactId } = saved.output as { artifactId: string };
    const run = db.createAssessmentRun({ projectId: project.id, artifactId, itemIds: null });
    const answer = (itemId: string, isCorrect: boolean | null, responseText = 'Yes.') =>
      db.createAttempt({
        projectId: project.id,
        artifactId,
        itemId,
        runId: run.id,
        questionId: run.items.find((item) => item.id === itemId)!.questionId,
        responseText,
        isCorrect,
      } as Parameters<typeof db.createAttempt>[0]);
    answer('q0', false);
    answer('q1', true);
    // Not marked yet, and left blank.
    answer('q2', null);
    answer('q2', false, '');
    await call('log_mistake', {
      topic: 'eigenvalues',
      errorType: 'conceptual_confusion',
      points: [{ said: '0 can’t be one', right: '0 can be one too.' }],
    });

    db.topics.merge(project.id, id('Valeurs propres'), id('Eigenvalues'));
    const [byName, byOther, kernels, unknown] = db.topics.records(project.id, [
      'eigenvalues',
      'Valeurs propres',
      'Kernels',
      'Cosets',
    ]);
    expect(byName).toMatchObject({
      name: 'Eigenvalues',
      answers: [{ isRight: false }, { isRight: true }],
      mistakes: [{ title: 'eigenvalues', said: '0 can’t be one' }],
      chats: [],
    });
    expect(byOther).toEqual(byName);
    expect([kernels, unknown]).toEqual([null, null]);

    const [mistake] = db.listMistakes({ projectId: project.id });
    db.updateMistake({ mistakeId: mistake!.id, resolved: true });
    expect(db.topics.records(project.id, ['Eigenvalues'])[0]!.mistakes).toEqual([]);
  });

  it('hears of what the items of plugins are about, for as long as they are there', async () => {
    const { db, project, call, id, names } = setUp();
    const content = (topics: string[]) => ({
      data: '{}',
      dataVersion: 1,
      markdown: null,
      topics,
    });
    const map = db.items.create({
      pluginId: 'concept-map',
      kind: 'map',
      projectId: project.id,
      title: 'Groups',
      content: content(['Quotient groups', 'Cosets']),
    });
    id('Kernels');
    // They are no topics of their own until something was done on them.
    expect(names()).toEqual([['Kernels']]);
    expect(knownTopics(db, project.id, 80)).toEqual(['Cosets', 'Kernels', 'Quotient groups']);
    // None pushes the other out.
    expect(knownTopics(db, project.id, 2)).toEqual(['Kernels', 'Quotient groups']);

    const quiz = (topic: string) => ({
      title: 'Quiz',
      items: [{ id: 'q', kind: 'short_answer', prompt: 'Why?', topic }],
    });
    expect((await call('save_quiz', quiz('Factor groups'))).output).toMatchObject({
      newTopics: ['Factor groups'],
      topicsInUse: ['Cosets', 'Kernels', 'Quotient groups'],
    });
    expect((await call('save_quiz', quiz('cosets'))).output).not.toHaveProperty('newTopics');
    // One of them can be what another name is merged into.
    const merge = { topic: 'Factor groups', into: 'Quotient groups' };
    expect((await call('merge_topics', merge)).isError).toBeFalsy();
    expect(names()).toContainEqual(['Quotient groups', 'Factor groups']);

    // Also when it was long ago that something was done on one, or it was merged.
    db.db.prepare("UPDATE topics SET created_at = '2020'").run();
    for (const name of ['Rings', 'Fields']) id(name);
    expect(knownTopics(db, project.id, 2)).toContain('Quotient groups');
    db.items.update(map.id, content(['Factor groups']));
    expect(knownTopics(db, project.id, 2)).toContain('Quotient groups');
    db.db.prepare("DELETE FROM topics WHERE name IN ('Rings', 'Fields')").run();

    db.items.update(map.id, content(['Orbits']));
    expect(knownTopics(db, project.id, 80)).toEqual(['Kernels', 'Orbits', 'Quotient groups']);
    db.items.delete(map.id);
    expect(knownTopics(db, project.id, 80)).toEqual(['Kernels', 'Quotient groups']);
  });
});
