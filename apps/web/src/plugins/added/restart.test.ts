import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { useFollowingFiles } from '../../state/following-files.ts';
import { untilSaved } from '../../state/work-under-way.ts';
import { restartBrokenWindow, restartWindow, takeHowToStart } from './restart.ts';

const { save, isClosing, keep, pass } = vi.hoisted(() => ({
  save: vi.fn<(typeof import('../../state/save-before-close.ts'))['saveBeforeClose']>(),
  isClosing: vi.fn<() => boolean>(),
  keep: vi.fn(async () => undefined),
  pass: vi.fn(),
}));
vi.mock('./last-look.ts', () => ({ keepLook: keep, passLook: pass }));
vi.mock('../../state/save-before-close.ts', () => ({
  saveBeforeClose: save,
  isWindowClosing: isClosing,
}));

const reload = vi.fn();
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('window', { location: { reload } });
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
  save.mockReset().mockResolvedValue(true);
  isClosing.mockReset().mockReturnValue(false);
  reload.mockReset();
  keep.mockClear();
  pass.mockClear();
});
/** Until the page is told to load again. It goes on after that, and so does what was clicked. */
async function reloaded(restarting: Promise<void>): Promise<void> {
  const isOver = vi.fn();
  void restarting.then(isOver);
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  await new Promise((resolve) => setTimeout(resolve));
  expect(isOver).not.toHaveBeenCalled();
  reload.mockClear();
}
afterEach(() => {
  useFollowingFiles.setState({ following: {} });
  vi.unstubAllGlobals();
});

it('starts again once everything is saved, and knows how, once', async () => {
  await reloaded(restartWindow({ withAdded: false }));
  expect(takeHowToStart()).toBe(false);
  expect(takeHowToStart()).toBeUndefined();
  await reloaded(restartWindow());
  expect(takeHowToStart()).toBeUndefined();
  // What a plugin that is turned off still wants is not waited for.
  await reloaded(restartWindow({ without: 'counter' }));
  expect(save).toHaveBeenLastCalledWith(undefined, expect.objectContaining({ without: 'counter' }));
});

it('says so and stays where something of the learner’s would be lost', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  save.mockResolvedValueOnce(false);
  await expect(restartWindow()).rejects.toThrow('could not be saved yet');
  save.mockRejectedValueOnce(new Error('No connection.'));
  await expect(restartWindow()).rejects.toThrow('could not be saved yet');
  useFollowingFiles.setState({ following: { p: [{} as never] } });
  await expect(restartWindow()).rejects.toThrow('Files are still being added');
  expect(reload).not.toHaveBeenCalled();

  // A window that broke has nothing better to wait for.
  save.mockRejectedValueOnce(new Error('No connection.'));
  await reloaded(restartBrokenWindow(false));
  said.mockRestore();
});

it('keeps a picture first, and passes it on last, unless the window stays', async () => {
  for (const restart of [() => restartWindow(), () => restartBrokenWindow(false)]) {
    await reloaded(restart());
    expect(keep).toHaveBeenCalledBefore(save);
    expect(pass).toHaveBeenCalledAfter(save);
    for (const mock of [keep, save, pass]) mock.mockClear();
  }
  save.mockResolvedValueOnce(false);
  await expect(restartWindow()).rejects.toThrow('could not be saved yet');
  expect(keep).toHaveBeenCalledOnce();
  expect(pass).not.toHaveBeenCalled();
});

it.each([
  ['a restart', () => restartWindow({ withAdded: false })],
  ['one of a window that broke', () => restartBrokenWindow(false)],
])('does not bring a window back that was closed meanwhile: %s', async (_, restart) => {
  const saved = Promise.withResolvers<boolean>();
  save.mockReturnValueOnce(saved.promise);
  const restarting = restart();
  isClosing.mockReturnValue(true);
  saved.resolve(true);
  await restarting;
  expect(reload).not.toHaveBeenCalled();
  // The next window starts as always.
  expect(takeHowToStart()).toBeUndefined();
});

it('does not start again over files that came while the picture was taken', async () => {
  keep.mockImplementationOnce(async () => {
    useFollowingFiles.setState({ following: { p: [{} as never] } });
    return undefined;
  });
  await expect(restartWindow()).rejects.toThrow('Files are still being added');
  expect(reload).not.toHaveBeenCalled();
});

it('knows of what got lost while the picture was taken', async () => {
  const taken = Promise.withResolvers<undefined>();
  keep.mockReturnValueOnce(taken.promise);
  const restarting = restartWindow();
  // Such as a field of a plugin that saves as it loses focus, which the click just did.
  await untilSaved(Promise.reject(new Error('No.'))).catch(() => undefined);
  taken.resolve(undefined);
  await reloaded(restarting);
  expect(save.mock.lastCall?.[1]?.work?.keepsWindow()).toBe(true);
});
