import type { ChildProcess } from 'node:child_process';
import { PluginsPausedSchema, type UiLocale, type WindowNews } from '@fairuz/contracts';
import type { App, Input, Menu, MenuItemConstructorOptions } from 'electron';

/**
 * “Start again without added plugins”. A plugin can do anything to the page, also blank it, so
 * the way out is the shell's own: in the menu, under keys that never reach the page, and on the icon.
 */
export const NO_PLUGINS_SWITCH = 'no-plugins';

/** In the language of the app. Nothing else in the shell is translated: Electron names the rest. */
const WORDS: Record<UiLocale, string> = {
  en: 'Start Again Without Added Plugins',
  fr: 'Redémarrer sans les extensions ajoutées',
  ar: 'إعادة التشغيل دون الإضافات التي أضفتها',
};

const KEYS = 'CmdOrCtrl+Alt+Shift+R';

export function isWithoutPluginsKey(input: Input, isMac: boolean): boolean {
  const { type, code, alt, shift, meta, control } = input;
  return type === 'keyDown' && code === 'KeyR' && alt && shift && (isMac ? meta : control);
}

export const withoutPluginsItem = (
  language: UiLocale,
  start: () => void,
): MenuItemConstructorOptions => ({ label: WORDS[language], accelerator: KEYS, click: start });

/** On the icon of the app. On Linux that is in its `.desktop` file (`electron-builder.yml`). */
export function putOnIcon(
  app: Pick<App, 'dock' | 'setUserTasks'>,
  Menus: Pick<typeof Menu, 'buildFromTemplate'>,
  { platform, language, start }: { platform: string; language: UiLocale; start: () => void },
): void {
  const title = WORDS[language];
  if (platform === 'darwin') {
    app.dock?.setMenu(Menus.buildFromTemplate([{ label: title, click: start }]));
  } else if (platform === 'win32') {
    app.setUserTasks([
      {
        program: process.execPath,
        arguments: `--${NO_PLUGINS_SWITCH}`,
        iconPath: process.execPath,
        iconIndex: 0,
        title,
        description: title,
      },
    ]);
  }
}

/** Hears from the server whether the added plugins are left out, to tell the one that replaces it. */
export function followPaused(
  server: Pick<ChildProcess, 'on'>,
  onPaused: (isPaused: boolean) => void,
): void {
  server.on('message', (message) => {
    const { data } = PluginsPausedSchema.safeParse(message);
    if (data) onPaused(data.isPaused);
  });
}

/** Tells the server what became of the window, which may not be able to say it any more. */
export function windowReporter(server: ChildProcess): (news: WindowNews['news']) => void {
  return (news) => {
    const message: WindowNews = { kind: 'plugins.window', news };
    if (server.connected) server.send(message, () => {});
  };
}
