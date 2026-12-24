import { type Project, serverMessage } from '@fairuz/contracts';
import { afterEach, expect, it } from 'vite-plus/test';
import type { FairuzRpcClient } from '../lib/rpc-client.ts';
import { RpcError } from '../lib/server-messages.ts';
import { saveAllEditors } from './autosave.ts';
import { projectEnded } from './ends-with-project.ts';
import { projectNote } from './project-notes.ts';
import { workbenchStore } from './workbench-store.ts';

const opened: string[] = [];
afterEach(() => {
  // What one leaves unsaved is not for the next one to save.
  for (const projectId of opened.splice(0)) projectEnded(projectId);
  workbenchStore.setState({ rpcClient: null } as never);
});

/** A project as the server keeps it: without spaces around its texts, and no old text over a new one. */
async function openNote(projectId: string, purpose: string) {
  opened.push(projectId);
  const server = { purpose, isDeleted: false, saves: 0 };
  const project = () => ({ id: projectId, purpose: server.purpose, tutorNote: '' }) as Project;
  const calls: Partial<FairuzRpcClient> = {
    getProject: async () => (server.isDeleted ? null : project()),
    updateProject: async (_id, changes) => {
      server.saves++;
      if (server.isDeleted) throw new RpcError(serverMessage('project_not_found', {}, 'gone'));
      if (changes.basedOn?.purpose !== server.purpose) {
        throw new RpcError(serverMessage('project_text_changed', {}, 'changed'));
      }
      server.purpose = changes.purpose!.trim();
      return project();
    },
  };
  workbenchStore.setState({
    rpcClient: calls as FairuzRpcClient,
    connection: { status: 'connected' } as never,
  });
  const note = projectNote({ id: projectId, name: 'French' }, 'purpose');
  await note.refresh();
  return { server, note, state: () => note.store.getState() };
}

it('keeps the spaces they typed, which the server leaves out, and saves once', async () => {
  const { server, note, state } = await openNote('spaces', 'An exam.');
  note.write('  An exam in June. ');
  await note.flush();
  await note.refresh();
  expect(server).toMatchObject({ purpose: 'An exam in June.', saves: 1 });
  expect(state()).toMatchObject({ text: '  An exam in June. ', status: 'saved' });
  note.write('  An exam in June. Mostly verbs.');
  await note.refresh();
  expect(state()).toMatchObject({ theirs: null, status: 'saved' });
  expect(server.purpose).toBe('An exam in June. Mostly verbs.');
});

it('never writes over what the tutor wrote and this window has not heard of', async () => {
  const { server, note, state } = await openNote('unheard', 'The test is on 14 January.');
  note.write('The test is on 14 January. Verbs.');
  server.purpose = 'The test is on 20 January.';
  await expect(note.flush()).rejects.toThrow();
  expect(server.purpose).toBe('The test is on 20 January.');
  expect(state()).toMatchObject({
    status: 'conflict',
    text: 'The test is on 14 January. Verbs.',
    theirs: { content: 'The test is on 20 January.' },
  });
});

it('says that it changed only when what is in the field did', async () => {
  const { server, note, state } = await openNote('arrivals', 'French.');
  expect(state().arrivals).toBe(0);
  note.write('French for Lyon.');
  await note.flush();
  await note.refresh();
  expect(state().arrivals).toBe(0);
  server.purpose = 'French for Lyon, by June.';
  await note.refresh();
  expect(state()).toMatchObject({ arrivals: 1, text: 'French for Lyon, by June.' });
});

it('holds nobody up over a project that is gone', async () => {
  const { server, note } = await openNote('gone', 'French.');
  note.write('French for Lyon.');
  server.isDeleted = true;
  await note.flush();
  expect(server.saves).toBe(1);
});

it('lets go of what could not be saved once its project is deleted', async () => {
  const { note, state } = await openNote('deleted', 'French.');
  const leave = note.show();
  note.write('x'.repeat(1501));
  expect(await saveAllEditors()).toBe(false);
  workbenchStore.setState({ globalError: null });
  projectEnded('deleted');
  leave();
  // Nothing says that it is still there, and nothing waits for it.
  expect(await saveAllEditors()).toBe(true);
  expect(state()).toMatchObject({ status: 'idle', text: 'French.' });
  expect(workbenchStore.getState().globalError).toBeNull();
  expect(projectNote({ id: 'deleted', name: 'French' }, 'purpose')).not.toBe(note);
});
