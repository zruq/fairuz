import { PLUGIN_ERROR_MAX_CHARS, PLUGIN_SCHEME } from '@fairuz/contracts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { isAdded } from '../plugins.ts';
import { withReactErrors } from './react-errors.ts';

/** Every script and every picture of an added plugin has such an address. */
const FROM = new RegExp(`${PLUGIN_SCHEME}://([a-z0-9-]+)/`);

/** Has an error that nobody caught written down as well. */
export function followErrors(): void {
  window.addEventListener('error', ({ error, message }) => writeDown(error ?? message));
  window.addEventListener('unhandledrejection', ({ reason }) => writeDown(reason));
}

interface Where {
  /** The plugin it is about, where that is known: what is thrown can have nothing of it in its stack. */
  pluginId?: string | undefined;
  /** What was being drawn, as React says it. */
  componentStack?: string | null | undefined;
}

/**
 * Has what goes wrong with an added plugin written in its folder, for whoever makes it. Often
 * the stack says whose it is, so this can be called with anything that was caught. Nothing happens
 * with an error of the app or of a plugin of ours.
 */
export function writeDown(error: unknown, { pluginId, componentStack }: Where = {}): void {
  const text = textOf(error);
  const id = pluginId ?? FROM.exec(text)?.[1] ?? FROM.exec(componentStack ?? '')?.[1];
  if (!id || !isAdded(id)) return;
  const drawn = drawnIn(componentStack ?? '');
  const where = drawn.length > 0 ? ['', 'This was being drawn:', ...drawn].join('\n') : '';
  void tell(id, `${toLastOfPlugin(text)}${where}`, false);
}

/** The code of a plugin did not load: the server has to know that nothing of it is there. */
export const didNotLoad = (id: string, error: unknown): Promise<void> =>
  tell(id, toLastOfPlugin(textOf(error)), true);

async function tell(id: string, about: string, isLoading: boolean): Promise<void> {
  // The mark that a script is a part of a plugin says nothing to whoever reads it.
  const text = withReactErrors(about).replaceAll('?module', '').slice(0, PLUGIN_ERROR_MAX_CHARS);
  await workbenchStore
    .getState()
    .rpcClient?.pluginFailed({ id, text, isLoading })
    .catch(() => undefined);
}

/** Without what comes after the last line that is the plugin's: that is all of the app and React. */
function toLastOfPlugin(text: string): string {
  const lines = text.split('\n');
  const last = lines.findLastIndex((line) => !IS_PLACE.test(line) || FROM.test(line));
  return lines.slice(0, last + 1).join('\n');
}
const IS_PLACE = /^\s*at /;

/** What React gives for a component that it can't find the place of: only its name. */
const NO_PLACE = ' (<anonymous>)';

/**
 * The components of the plugin that were being drawn, the innermost first. Around each part of a
 * plugin is a `Suspense` of the app (`PluginPart`), and what is further out is all of the app.
 */
function drawnIn(componentStack: string): string[] {
  const lines = componentStack.split('\n').filter((line) => IS_PLACE.test(line));
  const edge = lines.findIndex((line) => line.includes(`at Suspense${NO_PLACE}`));
  const inside = lines
    .slice(0, edge === -1 ? lines.findLastIndex((line) => FROM.test(line)) + 1 : edge)
    .filter((line) => FROM.test(line) || line.endsWith(NO_PLACE))
    .map((line) => line.replace(NO_PLACE, ''));
  // The elements that end it are around the view of the plugin.
  return inside.slice(0, inside.findLastIndex((line) => !/^\s*at [a-z]/.test(line)) + 1);
}

/** With where it was thrown. A plugin can throw anything, also what has no text at all. */
function textOf(error: unknown): string {
  try {
    return String((error instanceof Error && error.stack) || error);
  } catch {
    return 'Something was thrown that has no text. Throw an Error to see what and where.';
  }
}
