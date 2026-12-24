import { type GlobalProfile, PROFILE_MAX_CHARS, serverMessage } from '@fairuz/contracts';
import { describe, expect, it, vi } from 'vite-plus/test';
import { RpcError } from '../lib/server-messages.ts';
import { LearnerNote } from './learner-note.ts';

const DELAY_MS = 5;

/** The note's file, as the server keeps it: saves from an older version are refused. */
function fakeServer(content: string) {
  const file = { content, failing: false, saves: 0 };
  const profile = (): GlobalProfile => ({
    content: file.content,
    updatedAt: '2026-12-22T10:00:00.000Z',
    version: `v:${file.content}`,
    filePath: '/data/profile.md',
  });
  return {
    file,
    read: vi.fn(() => Promise.resolve(profile())),
    save: vi.fn((next: string, baseVersion: string) => {
      if (file.failing) return Promise.reject(new Error('offline'));
      if (baseVersion !== profile().version) {
        return Promise.reject(new RpcError(serverMessage('profile_changed', {}, 'changed')));
      }
      file.content = `${next.trimEnd()}\n`;
      file.saves++;
      return Promise.resolve(profile());
    }),
  };
}

async function openNote(content: string) {
  const server = fakeServer(content);
  const onLost = vi.fn();
  const note = new LearnerNote(server, onLost, {
    maxChars: PROFILE_MAX_CHARS,
    delayMs: DELAY_MS,
  });
  const leave = note.show();
  await note.refresh();
  return { server, note, onLost, leave, state: () => note.store.getState() };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, DELAY_MS * 4));

describe('LearnerNote', () => {
  it('saves once typing stops, each time from the version it last saved', async () => {
    const { server, note, state } = await openNote('One\n');
    note.write('One two');
    note.write('One two three');
    await settle();
    expect(server.file).toMatchObject({ content: 'One two three\n', saves: 1 });
    expect(state().status).toBe('saved');
    note.write('Four');
    await settle();
    expect(server.file).toMatchObject({ content: 'Four\n', saves: 2 });
  });

  it('is not saved until it is, also while that is tried again', async () => {
    const { server, note, state } = await openNote('One\n');
    const seen: string[] = [];
    note.store.subscribe(({ status }) => seen.at(-1) !== status && seen.push(status));
    server.file.failing = true;
    note.write('Two');
    await settle();
    await note.flush().catch(() => undefined);
    server.file.failing = false;
    await note.flush();
    // It never looks as if that was over in between.
    expect(seen).toEqual(['idle', 'saving', 'failed', 'saved']);
    expect(state().saved?.content).toBe('Two\n');
  });

  it('counts how often it could not be saved, and says once that it is after all', async () => {
    const { server, note, state } = await openNote('One\n');
    server.file.failing = true;
    note.write('Two');
    await settle();
    note.write('Two three');
    await settle();
    expect(state()).toMatchObject({ status: 'failed', failures: 2, isBack: false });
    server.file.failing = false;
    await note.flush();
    expect(state()).toMatchObject({ status: 'saved', failures: 0, isBack: true });
    note.write('Four');
    await note.flush();
    expect(state()).toMatchObject({ status: 'saved', isBack: false });
  });

  it('says no more that it is saved after all once something else is wrong', async () => {
    const { server, note, state } = await openNote('One\n');
    const failAndSave = async (text: string) => {
      server.file.failing = true;
      note.write(text);
      await settle();
      server.file.failing = false;
      await note.flush();
      expect(state()).toMatchObject({ status: 'saved', isBack: true });
    };
    await failAndSave('Two');
    note.write('x'.repeat(PROFILE_MAX_CHARS + 1));
    expect(state()).toMatchObject({ status: 'too_long', isBack: false });
    note.write('Three');
    expect(state()).toMatchObject({ status: 'idle', isBack: false });
    await settle();

    await failAndSave('Four');
    server.file.content = 'Theirs\n';
    note.write('Mine');
    await settle();
    expect(state()).toMatchObject({ status: 'conflict', isBack: false });
  });

  it('is saved after all also with something else in between', async () => {
    const { server, note, state } = await openNote('One\n');
    server.file.failing = true;
    note.write('Two');
    await settle();
    note.write('x'.repeat(PROFILE_MAX_CHARS + 1));
    expect(state().status).toBe('too_long');
    note.write('Three');
    // What they wrote is still not saved.
    expect(state().status).toBe('failed');
    server.file.failing = false;
    await settle();
    expect(state()).toMatchObject({ status: 'saved', failures: 0, isBack: true });

    server.file.failing = true;
    note.write('Mine');
    await settle();
    server.file.failing = false;
    server.file.content = 'Theirs\n';
    await note.refresh();
    expect(state().status).toBe('conflict');
    await note.keepMine();
    expect(server.file.content).toBe('Mine\n');
    expect(state()).toMatchObject({ status: 'saved', failures: 0, isBack: true });
  });

  it('has nothing left to say once theirs was taken', async () => {
    const { server, note, state } = await openNote('One\n');
    server.file.failing = true;
    note.write('Mine');
    await settle();
    server.file.failing = false;
    server.file.content = 'Theirs\n';
    await note.refresh();
    note.takeTheirs();
    expect(state()).toMatchObject({ status: 'idle', failures: 0, theirs: null });
    note.write('Theirs, and more');
    await note.flush();
    expect(state()).toMatchObject({ status: 'saved', isBack: false });
  });

  it('is too long whatever else happened to it meanwhile', async () => {
    const tooLong = 'x'.repeat(PROFILE_MAX_CHARS + 1);
    const { server, note, state } = await openNote('One\n');
    server.file.failing = true;
    note.write('Two');
    const saving = note.flush().catch(() => undefined);
    note.write(tooLong);
    await saving;
    expect(state().status).toBe('too_long');

    // The conflict goes with the change from outside, and this one stays.
    server.file.failing = false;
    server.file.content = 'Theirs\n';
    await note.refresh();
    expect(state().status).toBe('conflict');
    server.file.content = 'One\n';
    await note.refresh();
    expect(state()).toMatchObject({ status: 'too_long', theirs: null });
  });

  it('knows that it was saved where only the answer got lost', async () => {
    const { server, note, state } = await openNote('One\n');
    server.file.failing = true;
    note.write('Two');
    await settle();
    server.file.content = 'Two\n';
    await note.refresh();
    expect(state()).toMatchObject({ status: 'saved', failures: 0, isBack: true });
  });

  it('says that mine is too long also when I keep it', async () => {
    const { server, note, state } = await openNote('One\n');
    note.write('Mine');
    server.file.content = 'Theirs\n';
    await settle();
    expect(state().status).toBe('conflict');
    note.write('x'.repeat(PROFILE_MAX_CHARS + 1));
    await note.keepMine().catch(() => undefined);
    expect(state()).toMatchObject({ status: 'too_long', theirs: null });
    expect(server.file.content).toBe('Theirs\n');
  });

  it('leaves the file alone when only its last line break differs', async () => {
    const { server, note } = await openNote('One\n');
    note.write('One');
    await note.flush();
    expect(server.save).not.toHaveBeenCalled();
  });

  it('picks up what was typed while it was saving', async () => {
    const { server, note } = await openNote('');
    note.write('One');
    const saving = note.flush();
    note.write('One two');
    await saving;
    expect(server.file.content).toBe('One two\n');
  });

  it('shows the file as it was changed elsewhere when nothing is unsaved', async () => {
    const { server, note, state } = await openNote('One\n');
    server.file.content = 'Edited elsewhere\n';
    await note.refresh();
    expect(state()).toMatchObject({ text: 'Edited elsewhere\n', status: 'idle' });
  });

  it('asks which to keep when both changed, and overwrites neither until then', async () => {
    const { server, note, state } = await openNote('One\n');
    server.file.content = 'Theirs\n';
    note.write('Mine');
    await settle();
    expect(state()).toMatchObject({ text: 'Mine', status: 'conflict' });
    expect(state().theirs?.content).toBe('Theirs\n');
    note.write('Mine, longer');
    await settle();
    expect(server.file.content).toBe('Theirs\n');

    await note.keepMine();
    expect(server.file.content).toBe('Mine, longer\n');
    expect(state()).toMatchObject({ theirs: null, status: 'saved' });
  });

  it('can take the version from elsewhere instead', async () => {
    const { server, note, state } = await openNote('One\n');
    note.write('Mine');
    server.file.content = 'Theirs\n';
    await note.refresh();
    expect(state().status).toBe('conflict');
    note.takeTheirs();
    await settle();
    expect(state()).toMatchObject({ text: 'Theirs\n', theirs: null, status: 'idle' });
    expect(server.file).toMatchObject({ content: 'Theirs\n', saves: 0 });
  });

  it('saves without asking when the other change was the same, or changed nothing', async () => {
    const { server, note, state } = await openNote('One\n');
    server.file.content = 'One\n\n';
    note.write('Two');
    await settle();
    expect(server.file.content).toBe('Two\n');
    server.file.content = 'Three\n';
    note.write('Three');
    await settle();
    expect(state()).toMatchObject({ status: 'saved', theirs: null });
  });

  it('keeps text it could not save, says so on the way out, and saves it on return', async () => {
    const { server, note, onLost, leave, state } = await openNote('One\n');
    server.file.failing = true;
    note.write('Two');
    await settle();
    expect(state().status).toBe('failed');
    leave();
    await settle();
    expect(onLost).toHaveBeenCalledOnce();

    server.file.failing = false;
    note.show();
    await note.refresh();
    expect(server.file.content).toBe('Two\n');
    expect(state()).toMatchObject({ text: 'Two', status: 'saved' });
  });

  it('doesn’t try to save a note that is too long', async () => {
    const { server, note, state } = await openNote('');
    note.write('x'.repeat(PROFILE_MAX_CHARS + 1));
    await settle();
    expect(state().status).toBe('too_long');
    expect(server.save).not.toHaveBeenCalled();
    note.write('Short');
    await settle();
    expect(server.file.content).toBe('Short\n');
  });

  it('ignores a read that a save overtook', async () => {
    const { server, note, state } = await openNote('One\n');
    let answer: (profile: GlobalProfile) => void = () => {};
    const old = await server.read();
    server.read.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const reading = note.refresh();
    note.write('Two');
    await note.flush();
    answer(old);
    await reading;
    expect(state().text).toBe('Two');
  });
});
