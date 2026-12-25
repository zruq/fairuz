import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';

describe.runIf(process.platform === 'linux')('startAfterExit', () => {
  it('starts the program after this process, with its arguments and without its files', async () => {
    const module = JSON.stringify(join(import.meta.dirname, 'relaunch.ts'));
    const program =
      'kill -0 "$1" 2>/dev/null && echo "too early"; echo "$2"; ' +
      'grep NoNewPrivs /proc/$$/status; [ -e /proc/$$/fd/4 ] && echo "fd 4 is open"; echo end';
    const args = JSON.stringify(['-c', program, 'sh']);
    // Long after the shell has stopped looking for a process that is about to end: that begins
    // only when stdin closes.
    const script = `
      const { startAfterExit } = await import(${module});
      startAfterExit('/bin/sh', [...${args}, String(process.pid), 'an "odd" $argument']);
      setTimeout(() => process.exit(0), 3000);
    `;
    // File 4 is one it was started with and would hand on.
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      stdio: ['ignore', 'pipe', 'inherit', 'ignore', 'pipe'],
    });
    let text = '';
    child.stdout!.on('data', (chunk) => (text += chunk));
    await vi.waitFor(() => expect(text).toContain('end'), 8000);
    expect(text.trim().split('\n')).toEqual([
      'an "odd" $argument',
      expect.stringMatching(/^NoNewPrivs:\s+0$/),
      'end',
    ]);
  });
});
