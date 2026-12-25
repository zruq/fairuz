import type { ChildProcess } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { type GiveFileReply, GiveFileReplySchema, type GiveFileRequest } from '@fairuz/contracts';
import { serverChannel } from './server-channel.ts';

/** Tells the server where a file is; the window gets the id it answers with, or null. */
export type GiveFile = (
  path: string,
  /** To read it, unless it is a place to save to. */
  use?: GiveFileRequest['use'],
) => Promise<string | null>;

export function fileGiver(server: ChildProcess): GiveFile {
  const ask = serverChannel<GiveFileRequest, GiveFileReply>(server, GiveFileReplySchema);
  return async (path, use = 'read') => {
    if (!isAbsolute(path)) return null;
    const reply = await ask((id) => ({ kind: 'give_file.request', id, path, use }));
    return reply?.fileId ?? null;
  };
}
