import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import type { GiveFileRequest } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { fileGiver } from './give-files.ts';

/** A server that keeps what it is sent, and answers when told to. */
class FakeServer extends EventEmitter {
  connected = true;
  sent: GiveFileRequest[] = [];
  send = (message: GiveFileRequest, callback: (err: Error | null) => void) => {
    this.sent.push(message);
    callback(null);
    return true;
  };
}

const FILE_ID = `file_${'a'.repeat(32)}`;
const giverFor = (server: FakeServer) => fileGiver(server as unknown as ChildProcess);

describe('fileGiver', () => {
  it('waits for the server, so that the window cannot use the id too early', async () => {
    const server = new FakeServer();
    const given = giverFor(server)('/home/me/book.pdf');
    let settled = false;
    void given.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    const [request] = server.sent;
    expect(request?.path).toBe('/home/me/book.pdf');
    server.emit('message', { kind: 'give_file.reply', id: request?.id, fileId: FILE_ID });
    await expect(given).resolves.toBe(FILE_ID);
  });

  it('gives nothing without a whole path or without a server', async () => {
    const server = new FakeServer();
    const giveFile = giverFor(server);
    await expect(giveFile('book.pdf')).resolves.toBeNull();
    expect(server.sent).toHaveLength(0);
    const given = giveFile('/home/me/book.pdf');
    server.emit('disconnect');
    await expect(given).resolves.toBeNull();
    server.connected = false;
    await expect(giveFile('/home/me/book.pdf')).resolves.toBeNull();
  });
});
