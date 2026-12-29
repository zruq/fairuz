// @vitest-environment jsdom
import { type BackupState, type FoundBackup, type Project, serverMessage } from '@fairuz/contracts';
import { zipSync } from 'fflate';
import { act } from 'react';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { filesChosen } from '../../lib/incoming-files.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { RpcError } from '../../lib/server-messages.ts';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { useRestoring } from '../../state/backup.ts';
import { registerEditor } from '../../state/autosave.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { BackupSettings } from '../settings/backup-settings.tsx';
import { RestoreDialog } from './restore-dialog.tsx';

/** The connections that were given up. */
const closed: string[] = [];
/** Where the window went. */
const went = vi.hoisted(() => [] as unknown[]);
const at = vi.hoisted(() => ({ now: '/settings', hash: 'general' }));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => async (to: unknown) => void went.push(to),
  useLocation: ({ select }: { select: (at: object) => unknown }) =>
    select({ pathname: at.now, hash: at.hash }),
}));

setUpWindow();
beforeEach(() => {
  went.length = 0;
  Object.assign(at, { now: '/settings', hash: 'general' });
  window.sessionStorage.clear();
  useRestoring.setState({ offered: null });
  workbenchStore.setState({ isLeaving: false });
});

const NOTHING: BackupState = {
  job: null,
  problem: null,
  lastSavedAt: null,
  missing: 0,
  setAside: [],
};
const FOUND: FoundBackup = {
  fileId: `file_${'1'.repeat(32)}`,
  about: {
    format: 1,
    app: '0.1.0',
    database: 19,
    madeAt: '2026-12-26T14:05:00.000Z',
    projects: 4,
    missing: [],
  },
};
const ASIDE = { id: 'then', at: '2026-12-26T10:00:00.000Z', projects: 3, bytes: 1.24e9 };

/** The page of Settings and the window about restoring, on a server that says what it was asked. */
async function open({
  state = NOTHING,
  look = async () => FOUND,
  projects = 2,
  place = 'file_place' as string | null,
}: {
  state?: BackupState;
  look?: FairuzRpcClient['lookAtBackup'];
  projects?: number;
  place?: string | null;
} = {}) {
  const asked: unknown[] = [];
  closed.length = 0;
  const says = (...what: unknown[]) => {
    asked.push(what);
    return Promise.resolve(state);
  };
  vi.stubGlobal('fairuz', {
    giveFile: async (file: File) => `file_${file.name}`,
    chooseBackupPlace: async () => place,
  });
  const t = await show(
    [],
    <>
      <BackupSettings />
      <RestoreDialog />
    </>,
    {},
    {
      backupState: async () => state,
      saveBackup: (id) => says('save', id),
      lookAtBackup: look,
      restoreBackup: (id) => says('restore', id),
      goBackToSetAside: (id) => says('goBack', id),
      deleteSetAside: (id) => says('delete', id),
      stopBackup: () => says('stop'),
      close: () => void closed.push('closed'),
      listProjects: async () =>
        Array.from({ length: projects }, (_, i) => ({ id: `p${i}`, name: 'Law' }) as Project),
    },
  );
  await settle();
  return {
    ...t,
    asked,
    page: () => document.body.textContent,
    dialog: () => document.querySelector('[role=dialog]')?.textContent ?? null,
    tell: (next: Partial<BackupState>) =>
      settle(() =>
        workbenchStore
          .getState()
          .handleServerEvent({ kind: 'backup.updated', state: { ...NOTHING, ...next } }, t.cache),
      ),
    press: async (name: string) => {
      const button = [...document.querySelectorAll('button')].findLast(
        (one) => one.textContent === name,
      );
      await settle(() => button!.click());
      await settle();
    },
  };
}
const chosen = (file: File) =>
  filesChosen({ 0: file, length: 1, [Symbol.iterator]: Array.prototype[Symbol.iterator] } as never);
const zip = (name = 'Fairuz.zip') =>
  new File([zipSync({ 'book.pdf': new Uint8Array([1]) }) as Uint8Array<ArrayBuffer>], name);

it('saves to the place they choose, and says how far it is and what came of it', async () => {
  const t = await open();
  await t.press('Save a backup…');
  expect(t.asked).toEqual([['save', 'file_place']]);
  await t.tell({ job: { kind: 'save', fraction: 0.4 } });
  expect(t.page()).toContain('Saving…');
  // That is no reason for a window of its own.
  expect(t.dialog()).toBeNull();
  await t.press('Stop');
  expect(t.asked.at(-1)).toEqual(['stop']);
  await t.tell({ lastSavedAt: new Date(2026, 11, 26, 14, 5).toISOString(), missing: 2 });
  // A second one on the same day has another time.
  expect(t.page()).toMatch(/Last one: Dec 26, 2026, \d/);
  expect(t.page()).toContain('2 files are missing in Fairuz');
  const error = serverMessage('backup_no_space', { neededGb: 2.5 }, '');
  await t.tell({ problem: { kind: 'save', at: ASIDE.at, error } });
  expect(t.page()).toContain('This needs 2.5 GB.');
  expect(workbenchStore.getState().globalError).toBeNull();
});

it('says that one failed wherever they are, and once', async () => {
  at.now = '/';
  const error = serverMessage('backup_cut_off', {}, '');
  const problem = { kind: 'save' as const, at: ASIDE.at, error };
  const t = await open({ state: { ...NOTHING, problem } });
  const said = () => workbenchStore.getState().globalError;
  expect(said()).toContain('closed before the backup was done');
  workbenchStore.getState().setGlobalError(null);
  // The same problem is still named by the server.
  await t.tell({ problem });
  expect(said()).toBeNull();
  await t.tell({ problem: { ...problem, at: '2026-12-26T11:00:00.000Z' } });
  expect(said()).not.toBeNull();
});

it('says what it is about on the other pages of Settings', async () => {
  at.hash = 'plugins';
  const t = await open();
  const error = serverMessage('backup_failed', {}, '');
  await t.tell({ problem: { kind: 'save', at: ASIDE.at, error } });
  expect(workbenchStore.getState().globalError).toMatch(/^The backup wasn’t saved\./);
});

it('does nothing when they choose no place', async () => {
  const t = await open({ place: null });
  await t.press('Save a backup…');
  expect(t.asked).toEqual([]);
});

/** What is left of a file for the project. */
async function takenIn(file: File) {
  let incoming!: Awaited<ReturnType<typeof filesChosen>>;
  await act(async () => {
    incoming = await chosen(file);
  });
  await settle();
  return incoming;
}

it('takes a backup among other files for what it is', async () => {
  const t = await open();
  const incoming = await takenIn(zip());
  expect(incoming).toEqual({ files: [], unopened: [] });
  expect(t.dialog()).toContain('with 4 projects.');
  expect(t.dialog()).toContain('What you have now is set aside');
});

it('leaves any other zip to the project', async () => {
  const t = await open({ look: async () => null });
  const incoming = await takenIn(zip('course.zip'));
  expect(incoming.files.map(({ file }) => file.name)).toEqual(['book.pdf']);
  expect(t.dialog()).toBeNull();
});

it('restores once everything is saved, and leaves what is open', async () => {
  const t = await open();
  await settle(() => void chosen(zip()));
  let isSaved = false;
  const leave = registerEditor(() =>
    isSaved ? Promise.resolve() : Promise.reject(new Error('No.')),
  );
  await t.press('Restore');
  expect(t.asked).toEqual([]);
  expect(t.dialog()).toContain('Something you wrote isn’t saved yet.');
  isSaved = true;
  await t.press('Restore');
  leave();
  expect(t.asked).toEqual([['restore', FOUND.fileId]]);
  await t.tell({ job: { kind: 'restore', fraction: 0.5 } });
  expect(t.dialog()).toContain('Restoring…');
  expect(went).toEqual([]);
  await t.tell({ job: { kind: 'restore', fraction: 1 } });
  // What is on screen may not be in the backup.
  expect(went).toEqual([{ to: '/', search: {}, replace: true }]);
  // Nothing goes out any more that was meant for the old data.
  expect(workbenchStore.getState().isLeaving).toBe(true);
  expect(closed).toEqual(['closed']);
});

it('offers the same one again after it was stopped', async () => {
  const t = await open();
  await settle(() => void chosen(zip()));
  await t.press('Restore');
  await t.tell({ job: { kind: 'restore', fraction: 0.2 } });
  expect(t.dialog()).toContain('Restoring…');
  await t.press('Stop');
  await t.tell({});
  expect(t.dialog()).toContain('Restore this backup?');
  await t.press('Restore');
  expect(t.asked).toEqual([['restore', FOUND.fileId], ['stop'], ['restore', FOUND.fileId]]);
});

it('says why one cannot be restored', async () => {
  const error = serverMessage('backup_too_new', {}, '');
  const t = await open({ look: () => Promise.reject(new RpcError(error)) });
  await settle(() => void chosen(zip()));
  await settle();
  expect(t.dialog()).toContain('Update Fairuz, then try again.');
  await t.press('Close');
  expect(t.dialog()).toBeNull();
});

it('says so when the start before this could not put it in place', async () => {
  const error = serverMessage('backup_failed', {}, '');
  const problem = { kind: 'restore' as const, at: ASIDE.at, error };
  const t = await open({ state: { ...NOTHING, problem } });
  expect(t.dialog()).toContain('Nothing was changed.');
  await t.press('Close');
  expect(t.dialog()).toBeNull();
  // The page loads again.
  await t.render(<RestoreDialog key="again" />);
  expect(t.dialog()).toBeNull();
});

it('does not speak of what would be replaced where there is nothing', async () => {
  const t = await open({ projects: 0 });
  await settle(() => void chosen(zip()));
  await settle();
  expect(t.dialog()).toContain('with 4 projects.');
  expect(t.dialog()).not.toContain('set aside');
});

it('goes back to what was set aside, or deletes it, once asked', async () => {
  const t = await open({ state: { ...NOTHING, setAside: [ASIDE] } });
  expect(t.page()).toContain('3 projects · 1.2 GB');
  await t.press('Go back to it…');
  expect(t.asked).toEqual([]);
  await t.press('Go back');
  await t.press('Delete…');
  expect(t.dialog()).toContain('The 3 projects from then');
  await t.press('Delete');
  expect(t.asked).toEqual([
    ['goBack', 'then'],
    ['delete', 'then'],
  ]);
});
