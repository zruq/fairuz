import type { OfficeState } from '@fairuz/contracts';
import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { FileItem } from '../lib/file-intake.ts';
import {
  bringFiles,
  followingInto,
  forgetFiles,
  leaveOutFiles,
  reportNotAdded,
  takeNotAdded,
  useFollowingFiles,
} from './following-files.ts';
import { useNewProject } from './new-project.ts';

const server = vi.hoisted(() => ({
  office: { phase: 'ready' } as { phase: string },
  setUpOffice: vi.fn<() => Promise<unknown>>(),
  /** Finishes adding a file, by its title. */
  finish: new Map<string, (failure?: Error) => void>(),
}));
vi.mock('./use-workbench-data.ts', () => ({
  getReadyRpcClient: () => ({
    officeState: async () => server.office as OfficeState,
    setUpOffice: server.setUpOffice,
  }),
}));
vi.mock('./add-item.ts', () => ({
  whyNotAdded: (err: Error) => err.message,
  addItem: (_client: unknown, _projectId: string, { title }: FileItem) =>
    new Promise<void>((resolve, reject) => {
      server.finish.set(title, (failure) => (failure ? reject(failure) : resolve()));
    }),
}));

const item = (title: string, kind: FileItem['kind'] = 'pdf'): FileItem => ({
  kind,
  id: title,
  title,
  error: null,
  folders: [],
  file: new File(['pages'], title),
});
const client = new QueryClient();
const waiting = () => followingInto('p')(useFollowingFiles.getState()).map(({ id }) => id);
const notAdded = () => useFollowingFiles.getState().notAdded.p;
const begun = (title: string) =>
  vi.waitFor(() => expect([...server.finish.keys()]).toContain(title));
const isSlides = ({ kind }: { kind: string }) => kind === 'slides';

describe('the files of a new project', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    server.office = { phase: 'ready' };
    server.setUpOffice.mockReset().mockResolvedValue({});
    server.finish.clear();
    useNewProject.getState().reset();
    forgetFiles('p');
  });

  it('come in without those that wait for LibreOffice holding them up', async () => {
    let done = () => {};
    server.office = { phase: 'downloading' };
    server.setUpOffice.mockReturnValue(new Promise<void>((resolve) => (done = resolve)));
    bringFiles(client, 'p', [item('Slides', 'slides'), item('Book'), item('Exam')]);
    await begun('Book');
    server.finish.get('Book')?.();
    await begun('Exam');
    server.finish.get('Exam')?.();
    await vi.waitFor(() => expect(waiting()).toEqual(['Slides']));
    expect(server.finish.has('Slides')).toBe(false);
    done();
    await begun('Slides');
    server.finish.get('Slides')?.();
    await vi.waitFor(() => expect(waiting()).toEqual([]));
    expect(notAdded()).toBeUndefined();
  });

  it('wait while the learner is asked about LibreOffice, and go on after it', async () => {
    server.office = { phase: 'missing' };
    useNewProject.getState().setMade('p', { add: () => {}, leaveOut: () => {} });
    bringFiles(client, 'p', [item('Slides', 'slides')]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(server.finish.size).toBe(0);
    expect(waiting()).toEqual(['Slides']);
    server.office = { phase: 'ready' };
    bringFiles(client, 'p');
    await begun('Slides');
    server.finish.get('Slides')?.();
    await vi.waitFor(() => expect(waiting()).toEqual([]));
  });

  it('say why one did not make it, but not one that is no longer wanted', async () => {
    bringFiles(client, 'p', [item('Book'), item('Slides', 'slides')]);
    await begun('Book');
    await begun('Slides');
    leaveOutFiles('p', isSlides);
    server.finish.get('Slides')?.(new Error('gone'));
    server.finish.get('Book')?.(new Error('damaged'));
    await vi.waitFor(() => expect(waiting()).toEqual([]));
    reportNotAdded('p', { skipped: ['grades.xlsx'] });
    expect(notAdded()).toMatchObject({
      items: [{ title: 'Book', error: 'damaged' }],
      skipped: ['grades.xlsx'],
      unopened: [],
    });
    takeNotAdded('p');
    expect(notAdded()).toBeUndefined();
  });
});
