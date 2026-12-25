import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { RestartRequestSchema } from '@fairuz/contracts';
import { type BrowserWindow, dialog } from 'electron';

/** The server asks for another one in its place, when a backup is ready to be put back. */
export function followRestarts(server: Pick<ChildProcess, 'on'>, restart: () => void): void {
  server.on('message', (message) => {
    if (RestartRequestSchema.safeParse(message).success) restart();
  });
}

/** `Fairuz 2026-12-26.zip`, by the calendar of this computer. */
export function backupName(now: Date): string {
  const two = (part: number) => String(part).padStart(2, '0');
  return `Fairuz ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.zip`;
}

/** Null when they thought better of it. The dialog has asked about a file that is there already. */
export async function chooseBackupPlace(
  window: BrowserWindow,
  folder: string,
): Promise<string | null> {
  const { filePath } = await dialog.showSaveDialog(window, {
    defaultPath: join(folder, backupName(new Date())),
    filters: [{ name: 'Zip', extensions: ['zip'] }],
    properties: ['createDirectory', 'showOverwriteConfirmation'],
  });
  if (!filePath) return null;
  // Some systems leave the ending off. With it, it must not take the place of another file.
  const named = `${filePath}.zip`;
  return extname(filePath).toLowerCase() === '.zip' || existsSync(named) ? filePath : named;
}
