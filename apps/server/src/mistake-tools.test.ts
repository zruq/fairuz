import type { Mistake } from '@fairuz/contracts';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { closedAfterTest, createTestDir, removeTestDir } from './test-support.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

function setUp() {
  const dir = createTestDir('mistake-tools-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const saved: Mistake[] = [];
  const executor = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile: new ProfileService(paths.profilePath),
    onMistakeSaved: (mistake) => saved.push(mistake),
  });
  const project = db.createProject({ name: 'Algebra' });
  const log = (topic: string, projectId = project.id) =>
    db.createMistake({
      projectId,
      errorType: 'conceptual_confusion',
      topic,
      contents: { points: [], toDo: [] },
    }).mistake.id;
  const run = (tool: string, input: object) =>
    executor.execute({ projectId: project.id }, tool, input);
  const weakSpots = async () => {
    const { output } = await run('get_weak_spots', {});
    const { openMistakes, resolvedLately } = output as {
      openMistakes: Mistake[];
      resolvedLately: Mistake[];
    };
    return {
      open: openMistakes.map(({ id }) => id),
      resolved: resolvedLately.map(({ id }) => id),
    };
  };
  return { db, log, run, weakSpots, saved };
}

describe('update_mistake', () => {
  it('closes a mistake and opens it again, and the window hears of both', async () => {
    const { log, run, weakSpots, saved } = setUp();
    const cosets = log('Cosets');
    const ideals = log('Ideals');
    expect((await weakSpots()).open.toSorted()).toEqual([cosets, ideals].toSorted());

    const closed = await run('update_mistake', { mistakeId: cosets, resolved: true });
    expect(closed.output).toMatchObject({ mistake: { id: cosets, resolved: true } });
    expect(await weakSpots()).toEqual({ open: [ideals], resolved: [cosets] });
    // Nothing changes the second time.
    await run('update_mistake', { mistakeId: cosets, resolved: true });
    expect(saved.map(({ resolved }) => resolved)).toEqual([true]);

    await run('update_mistake', { mistakeId: cosets, resolved: false });
    expect((await weakSpots()).resolved).toEqual([]);
    expect(saved.map(({ resolved }) => resolved)).toEqual([true, false]);
  });

  it('refuses mistakes of other projects', async () => {
    const { db, log, run } = setUp();
    const foreign = log('Secret', db.createProject({ name: 'Private' }).id);
    const refused = await run('update_mistake', { mistakeId: foreign, resolved: true });
    expect(refused.isError).toBe(true);
    expect(db.listMistakes({ projectId: db.listProjects()[0]!.id, resolved: true })).toEqual([]);
  });
});
