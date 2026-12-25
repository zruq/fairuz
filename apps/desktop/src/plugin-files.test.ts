import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PluginFileReply, PluginFileRequest, TrashReply } from '@fairuz/contracts';
import { describe, expect, it, vi } from 'vite-plus/test';
import { pluginFileServer, serveTrash } from './plugin-files.ts';

/** A server that answers as told. */
class FakeServer extends EventEmitter {
  connected = true;
  sent: Array<PluginFileRequest | TrashReply> = [];
  file: PluginFileReply['file'] = null;
  send = (message: PluginFileRequest | TrashReply, callback: (err: Error | null) => void) => {
    this.sent.push(message);
    callback(null);
    if (message.kind === 'plugin_file.request') {
      this.emit('message', { kind: 'plugin_file.reply', id: message.id, file: this.file });
    }
    return true;
  };
}

describe('pluginFileServer', () => {
  const start = (file: PluginFileReply['file']) => {
    const server = new FakeServer();
    server.file = file;
    const fetchFile = vi.fn(
      async () => new Response('ding', { headers: { 'content-type': 'audio/mpeg', etag: 'x' } }),
    );
    const answer = pluginFileServer(server as unknown as ChildProcess, fetchFile);
    return { server, fetchFile, answer };
  };
  const url = 'fairuz-plugin://flashcards/deck.tsx?module';

  it('gives a script as the server made it, readable for the page', async () => {
    const { server, answer } = start({ script: 'made()' });
    const response = await answer({ url });
    expect(server.sent).toMatchObject([{ kind: 'plugin_file.request', url }]);
    expect(await response.text()).toBe('made()');
    expect(Object.fromEntries(response.headers)).toEqual({
      'content-type': 'text/javascript; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    });
  });

  it('gives any other file as it is', async () => {
    const path = resolve('/data/plugins/flashcards/a sound.mp3');
    const { fetchFile, answer } = start({ path });
    const response = await answer({ url });
    expect(fetchFile).toHaveBeenCalledWith(pathToFileURL(path).href);
    expect(await response.text()).toBe('ding');
    expect(response.headers.get('content-type')).toBe('audio/mpeg');
  });

  it('gives nothing the server does not, nor without a server', async () => {
    const { server, answer } = start(null);
    expect((await answer({ url })).status).toBe(404);
    server.connected = false;
    expect((await answer({ url })).status).toBe(404);
  });
});

describe('serveTrash', () => {
  it('moves the folder of a plugin, and nothing else', async () => {
    const server = new FakeServer();
    const moved: string[] = [];
    const trashItem = async (path: string) => {
      if (path.endsWith('locked')) throw new Error('It is locked.');
      moved.push(path);
    };
    serveTrash(server as unknown as ChildProcess, { dir: '/data/plugins', trashItem });
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const paths = ['flashcards', 'locked', '', '../fairuz.sqlite', '../../home'];
    for (const [id, path] of paths.entries()) {
      const request = { kind: 'trash.request', id: String(id), path: `/data/plugins/${path}` };
      server.emit('message', request);
    }
    await vi.waitFor(() => expect(server.sent).toHaveLength(paths.length));
    said.mockRestore();
    const answers = server.sent as TrashReply[];
    expect(answers.filter(({ isDone }) => isDone).map(({ id }) => id)).toEqual(['0']);
    expect(moved).toEqual(['/data/plugins/flashcards']);
  });
});
