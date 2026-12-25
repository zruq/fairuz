import { EventEmitter } from 'node:events';
import { WindowNewsSchema } from '@fairuz/contracts';
import type { Input } from 'electron';
import { expect, it, vi } from 'vite-plus/test';
import { followPaused, isWithoutPluginsKey, putOnIcon, windowReporter } from './without-plugins.ts';

const keys = (more: Partial<Input>): Input =>
  ({
    type: 'keyDown',
    code: 'KeyR',
    alt: true,
    shift: true,
    meta: false,
    control: false,
    ...more,
  }) as Input;

it('knows its keys by where they are, so that any keyboard has them', () => {
  expect(isWithoutPluginsKey(keys({ control: true, key: 'ق' }), false)).toBe(true);
  expect(isWithoutPluginsKey(keys({ meta: true }), true)).toBe(true);
  expect(isWithoutPluginsKey(keys({ control: true }), true)).toBe(false);
  expect(isWithoutPluginsKey(keys({ control: true, shift: false }), false)).toBe(false);
  expect(isWithoutPluginsKey(keys({ control: true, type: 'keyUp' }), false)).toBe(false);
});

it('is on the icon on Windows and macOS', () => {
  const setUserTasks = vi.fn(() => true);
  const setMenu = vi.fn();
  const start = vi.fn();
  const on = (platform: string) =>
    putOnIcon(
      { setUserTasks, dock: { setMenu } as never },
      { buildFromTemplate: (items: unknown) => items as never },
      { platform, language: 'fr', start },
    );
  on('linux');
  expect([setUserTasks, setMenu].map((set) => set.mock.calls)).toEqual([[], []]);
  on('win32');
  expect(setUserTasks).toHaveBeenCalledWith([
    expect.objectContaining({
      arguments: '--no-plugins',
      title: 'Redémarrer sans les extensions ajoutées',
    }),
  ]);
  on('darwin');
  expect(setMenu).toHaveBeenCalledWith([expect.objectContaining({ click: start })]);
});

it('hears from the server that they are left out, for the one that takes over', () => {
  const server = new EventEmitter();
  const onPaused = vi.fn();
  followPaused(server as never, onPaused);
  server.emit('message', { kind: 'plugins.paused', isPaused: true });
  server.emit('message', { kind: 'trash.request', id: '1', path: '/' });
  expect(onPaused.mock.calls).toEqual([[true]]);
});

it('tells the server about the window, and nothing once that is gone', () => {
  const send = vi.fn();
  const server = Object.assign(new EventEmitter(), { connected: true, send });
  const report = windowReporter(server as never);
  report('without');
  expect(WindowNewsSchema.parse(send.mock.calls[0]![0]).news).toBe('without');
  server.connected = false;
  report('closed');
  expect(send).toHaveBeenCalledOnce();
});
