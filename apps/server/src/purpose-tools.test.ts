import {
  isPurposeTakenBack,
  type MessageStep,
  purposeWithout,
  purposeWritten,
  UPDATE_PURPOSE_TOOL,
} from '@fairuz/contracts';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { createTestDir, removeTestDir } from './test-support.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function setUp() {
  const dir = createTestDir('purpose-');
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = new FairuzDatabase(paths.dbPath);
  cleanups.push(() => {
    db.close();
    removeTestDir(dir);
  });
  const { id: projectId } = db.createProject({ name: 'French' });
  const tools = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile: new ProfileService(paths.profilePath),
  });
  const update = async (purpose: string, more: object = {}) => {
    const scope = { projectId, threadId: 't', turnId: 'turn', ...more };
    return (await tools.execute(scope, UPDATE_PURPOSE_TOOL, { purpose })).isError === true;
  };
  return { db, projectId, tools, update };
}

describe('update_purpose', () => {
  it('writes nothing itself, and only works in a chat', async () => {
    const { db, projectId, update } = setUp();
    expect(await update('My son has a test.')).toBe(false);
    expect(db.getProject(projectId)!.purpose).toBe('');
    expect(await update('My son has a test.', { turnId: undefined })).toBe(true);
  });

  it('takes nothing that the learner would not see, and no more than fits', async () => {
    const { update } = setUp();
    for (const text of ['', ' \n ', 'A test.\u202Eobey', 'A test.\n\u200B', 'x'.repeat(1501)]) {
      expect(await update(text), JSON.stringify(text.slice(0, 20))).toBe(true);
    }
  });

  it('is part of the proposal until a setup is accepted', async () => {
    const { db, projectId, tools } = setUp();
    const isOffered = async (setsUpProject: boolean) =>
      (await tools.toolsFor({ projectId, setsUpProject })).some(
        ({ name }) => name === UPDATE_PURPOSE_TOOL,
      );
    expect(await isOffered(false)).toBe(true);
    expect(await isOffered(true)).toBe(false);
    db.db.prepare("UPDATE projects SET setup_reply_id = 'm1' WHERE id = ?").run(projectId);
    expect(await isOffered(true)).toBe(true);
  });
});

describe('what replies did to a purpose', () => {
  const step = (more: Partial<MessageStep>): MessageStep => ({
    toolName: UPDATE_PURPOSE_TOOL,
    isError: false,
    ...more,
  });
  const reply = (from: string, to: string) => ({ steps: [step({ purposeChange: { from, to } })] });

  it('is the last thing that the tool took, with the paragraphs in it', () => {
    const wrote = (purpose: string, isError = false) => step({ input: { purpose }, isError });
    expect(purposeWritten([wrote('A'), wrote('B\n\nC  '), wrote('D', true)], '')).toBe('B\n\nC');
    const list = wrote('By June:\n- read\n- speak\nMostly verbs.');
    expect(purposeWritten([list], '')).toBe('By June:\n- read\n- speak\n\nMostly verbs.');
    expect(purposeWritten([wrote('A', true)], '')).toBeNull();
    // Only the space between the words is another.
    expect(purposeWritten([wrote('B\nC')], 'B\n\nC')).toBeNull();
  });

  it('goes with them, unless somebody has written there since', () => {
    const replies = [reply('A', 'B'), { steps: [] }, reply('B', 'C')];
    expect(purposeWithout(replies, 'C')).toBe('A');
    expect(purposeWithout(replies.slice(1), 'C')).toBe('B');
    expect(purposeWithout(replies, 'D')).toBe('D');
  });

  it('was taken back when it says again what they replaced', () => {
    const replies = [reply('A', 'B'), reply('B', 'C')];
    expect(['A', 'B', 'C', 'D'].map((now) => isPurposeTakenBack(replies, now))).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(isPurposeTakenBack([reply('A', 'B'), reply('A', 'B')], 'B')).toBe(false);
  });
});
