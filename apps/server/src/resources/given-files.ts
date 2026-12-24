import { randomUUID } from 'node:crypto';
import { type GiveFileReply, type GiveFileRequest, GiveFileRequestSchema } from '@fairuz/contracts';
import type { ParentChannel } from '../shell-channel.ts';
import { userError } from '../user-error.ts';

type Use = GiveFileRequest['use'];

/** Where the files are that the learner picked or dropped, by the id the window has for each. */
export class GivenFiles {
  private readonly files = new Map<string, { path: string; use: Use }>();

  give(path: string, use: Use = 'read'): string {
    const fileId = `file_${randomUUID().replaceAll('-', '')}`;
    this.files.set(fileId, { path, use });
    return fileId;
  }

  /** An id is for one use: whoever tries again asks the shell again. */
  take(fileId: string, use: Use = 'read'): string {
    const path = this.see(fileId, use);
    this.files.delete(fileId);
    return path;
  }

  /** For what can be stopped and begun again. One to read is never one to write over. */
  see(fileId: string, use: Use = 'read'): string {
    const file = this.files.get(fileId);
    if (file?.use !== use) throw userError('upload_failed', {}, `No file was given as ${fileId}`);
    return file.path;
  }
}

/** The files that the desktop shell hands over. None when the server runs on its own. */
export function desktopGivenFiles(parent: ParentChannel<GiveFileReply> = process): GivenFiles {
  const files = new GivenFiles();
  parent.on('message', (message) => {
    const request = GiveFileRequestSchema.safeParse(message);
    if (!request.success) return;
    const { id, path, use } = request.data;
    parent.send?.({ kind: 'give_file.reply', id, fileId: files.give(path, use) }, () => {});
  });
  return files;
}
