import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

/** Helpers for the tests that start real (fake CLI) processes. */

/** A new folder outside `/tmp`, which Fairuz refuses to keep data in. */
export function createTestDir(prefix: string): string {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, prefix));
}

const databases: Array<{ close: () => void }> = [];

/** Has a database closed before `removeTestDir`: Windows removes no file that SQLite has open. */
export function closedAfterTest<T extends { close: () => void }>(db: T): T {
  databases.push(db);
  return db;
}

export function removeTestDir(dir: string): void {
  for (const db of databases.splice(0)) db.close();
  // There a program that was just stopped can hold on to the folder it ran in.
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
}

/** Writes an executable `/bin/sh` script, creating its folder. */
export function writeShellScript(path: string, body: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Process ids that fakes appended to `file`, one a line. */
export function readPids(file: string): number[] {
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(Number) : [];
}

export async function waitUntil(condition: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');
    await new Promise((r) => setTimeout(r, 20));
  }
}

const WINDOW_ORIGIN = 'http://127.0.0.1:5173';

/** The `WebSocket` of a window, for tests of the web app: the one of Node does not know jsdom's events. */
export class WindowSocket extends WebSocket {
  constructor(url: string) {
    super(url, { origin: WINDOW_ORIGIN });
  }
}

/** One call over the server's own RPC socket. */
export function callRpc<Result>(
  server: { wsUrl: string; sessionToken: string },
  method: string,
  params: unknown = {},
): Promise<Result> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: WINDOW_ORIGIN,
    });
    ws.once('error', reject);
    ws.once('close', () => reject(new Error(`${method}: the socket closed`)));
    ws.once('open', () => ws.send(JSON.stringify({ id: 'call', method, params })));
    ws.on('message', (data) => {
      const message = JSON.parse((data as Buffer).toString('utf8')) as {
        id?: string;
        ok?: boolean;
        result?: Result;
      };
      if (message.id !== 'call') return;
      if (message.ok) resolve(message.result as Result);
      else reject(new Error(`${method} failed: ${JSON.stringify(message)}`));
      ws.close();
    });
  });
}

/**
 * The start of a fake CLI (a Node script) that refuses to go: it ignores SIGTERM and the end of
 * its input, and so does the child it starts. Its first argument is a file for both process ids.
 */
export const STUBBORN_CLI = String.raw`
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
process.on('SIGTERM', () => {});
setInterval(() => {}, 1000);
const child = spawn(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)'], { stdio: 'inherit' });
appendFileSync(process.argv[2], process.pid + '\n' + child.pid + '\n');
const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');
`;

/** A stubborn `claude` that prints half a reply. */
export const STUBBORN_CLAUDE = `${STUBBORN_CLI}
const event = (event) => out({ type: 'stream_event', event, session_id: 's', parent_tool_use_id: null });
event({ type: 'message_start', message: { id: 'msg_1' } });
event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Half an answer from claude' } });
`;
