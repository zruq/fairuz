import {
  type PluginFileReply,
  PluginFileRequestSchema,
  type PluginsPaused,
  type TrashReply,
  TrashReplySchema,
  type TrashRequest,
  WindowNewsSchema,
} from '@fairuz/contracts';
import { type ParentChannel, shellChannel } from '../shell-channel.ts';
import type { AddedPlugins } from './added-plugins.ts';

/** Answers the window, which asks for the files of plugins through the desktop shell. */
export function servePluginFiles(
  plugins: Pick<AddedPlugins, 'file'>,
  parent: ParentChannel<PluginFileReply> = process,
): void {
  parent.on('message', (message) => {
    const request = PluginFileRequestSchema.safeParse(message);
    if (!request.success) return;
    const { id, url } = request.data;
    let file: PluginFileReply['file'] = null;
    try {
      file = plugins.file(url);
    } catch (err) {
      // Changed since it was checked. The window says that it did not load.
      console.warn(`[fairuz] ${url} could not be made:`, err);
    }
    parent.send?.({ kind: 'plugin_file.reply', id, file }, () => {});
  });
}

/** What the shell says of the window, which may not be able to say anything itself. */
export function followWindow(
  plugins: Pick<AddedPlugins, 'onWindow'>,
  parent: ParentChannel<never> = process,
): void {
  parent.on('message', (message) => {
    const { data } = WindowNewsSchema.safeParse(message);
    if (data) plugins.onWindow(data.news);
  });
}

/** Tells the shell whether the added plugins are left out, for a server that takes over from this one. */
export function tellPaused(
  isPaused: boolean,
  parent: ParentChannel<PluginsPaused> = process,
): void {
  parent.send?.({ kind: 'plugins.paused', isPaused }, () => {});
}

/** Moves something to the trash of the system. False when that did not work. */
export type Trash = (path: string) => Promise<boolean>;

/** Only Electron can. Undefined when the server runs on its own. */
export function desktopTrash(parent: ParentChannel<TrashRequest> = process): Trash | undefined {
  const ask = shellChannel<TrashRequest, TrashReply>(parent, TrashReplySchema);
  return (
    ask &&
    (async (path) => (await ask((id) => ({ kind: 'trash.request', id, path })))?.isDone === true)
  );
}
