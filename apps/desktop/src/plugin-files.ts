import type { ChildProcess } from 'node:child_process';
import { isAbsolute, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  type PluginFileReply,
  PluginFileReplySchema,
  type PluginFileRequest,
  PLUGIN_SCHEME,
  TrashRequestSchema,
} from '@fairuz/contracts';
import { serverChannel } from './server-channel.ts';

/**
 * The only JavaScript the window runs, sent with its page: that of the app, and of the plugins
 * the server gives out. PDFium needs WebAssembly.
 */
export const SCRIPT_POLICY = `script-src 'self' 'wasm-unsafe-eval' ${PLUGIN_SCHEME}:`;

/**
 * Answers the window at `fairuz-plugin://<id>/<file>`. The server knows which plugins run and what
 * is in their folders, so it says what goes out.
 */
export function pluginFileServer(
  server: ChildProcess,
  fetchFile: (url: string) => Promise<Response>,
): (request: Pick<Request, 'url'>) => Promise<Response> {
  const ask = serverChannel<PluginFileRequest, PluginFileReply>(server, PluginFileReplySchema);
  return async ({ url }) => {
    const file = (await ask((id) => ({ kind: 'plugin_file.request', id, url })))?.file;
    // Another origin than the page: errors in a script are only told with these.
    const headers = new Headers({
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    });
    if (!file) return new Response('Not Found', { status: 404, headers });
    if ('script' in file) {
      headers.set('content-type', 'text/javascript; charset=utf-8');
      return new Response(file.script, { headers });
    }
    const { body, status, headers: own } = await fetchFile(pathToFileURL(file.path).toString());
    headers.set('content-type', own.get('content-type') ?? 'application/octet-stream');
    return new Response(body, { status, headers });
  };
}

/** Moves the folders of plugins to the trash for the server, and nothing else. */
export function serveTrash(
  server: ChildProcess,
  { dir, trashItem }: { dir: string; trashItem: (path: string) => Promise<void> },
): void {
  server.on('message', (message) => {
    const request = TrashRequestSchema.safeParse(message).data;
    if (!request) return;
    const inside = relative(dir, request.path);
    const isFolderOfOne = inside !== '' && !isAbsolute(inside) && !inside.split(sep).includes('..');
    const moved = isFolderOfOne
      ? trashItem(request.path).then(
          () => true,
          (err: unknown) => {
            console.error('[fairuz] a plugin could not be moved to the trash:', err);
            return false;
          },
        )
      : Promise.resolve(false);
    void moved.then((isDone) => {
      if (server.connected) server.send({ kind: 'trash.reply', id: request.id, isDone }, () => {});
    });
  });
}
