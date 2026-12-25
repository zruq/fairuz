import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

/**
 * Waits for the end of the process `$1`, which closes stdin and is over soon after, then runs the
 * rest as a process of its own (see `runsReplacedFile`). First closes the files that process had
 * open: they would keep its AppImage mounted. Only bash can close those above 9; the AppImage's own
 * is one of the first.
 */
const SCRIPT = `
for fd in /proc/$$/fd/*; do
  fd=\${fd##*/}
  case $fd in
    [0-2]) ;;
    [3-9]) eval "exec $fd>&-" ;;
    *) if [ -n "$BASH_VERSION" ]; then eval "exec $fd>&-"; fi ;;
  esac
done
pid=$1
shift
read -r _
for _ in 1 2 3 4 5 6 7 8 9 10; do
  kill -0 "$pid" 2>/dev/null || break
  sleep 0.2
done
"$@" </dev/null &
`;

/**
 * Linux: starts `program` once this process has ended. Not `app.relaunch`: whatever that starts can
 * never gain privileges (`no_new_privs`), so an AppImage cannot mount itself and `pkexec` cannot
 * ask for a password.
 */
export function startAfterExit(program: string, args: string[]): void {
  const shell = existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh';
  spawn(shell, ['-c', SCRIPT, 'fairuz', String(process.pid), program, ...args], {
    detached: true,
    stdio: ['pipe', 'inherit', 'inherit'],
  }).on('error', (err) => console.error('[fairuz] starting again failed:', err));
}
