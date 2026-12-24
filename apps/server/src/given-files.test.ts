import { EventEmitter } from 'node:events';
import { GiveFileReplySchema, ImportResourceInputSchema } from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import { desktopGivenFiles } from './resources/given-files.ts';
import type { ParentChannel } from './shell-channel.ts';

it('knows the files the shell hands over, each for one use', () => {
  const sent: unknown[] = [];
  const shell = Object.assign(new EventEmitter(), {
    send: (message: unknown) => sent.push(message) > 0,
  });
  const files = desktopGivenFiles(shell as unknown as ParentChannel);
  shell.emit('message', { kind: 'give_file.request', id: '1', path: '/home/me/book.pdf' });
  const { id, fileId } = GiveFileReplySchema.parse(sent[0]);
  expect(id).toBe('1');
  expect(files.take(fileId)).toBe('/home/me/book.pdf');
  expect(() => files.take(fileId)).toThrow();
});

it('takes no path from the window, only an id', () => {
  const input = { projectId: 'p' };
  expect(ImportResourceInputSchema.safeParse({ ...input, sourcePath: '/etc/passwd' }).success).toBe(
    false,
  );
  expect(ImportResourceInputSchema.safeParse({ ...input, fileId: '/etc/passwd' }).success).toBe(
    false,
  );
  const upload = { ...input, uploadId: `up_${'0'.repeat(32)}` };
  expect(ImportResourceInputSchema.safeParse(upload).success).toBe(true);
});
