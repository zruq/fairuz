import { msg, ph } from '@lingui/core/macro';
import { i18n } from '../../i18n/i18n.ts';
import { untilSaved } from '../../state/work-under-way.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { writeDown } from '../added/errors.ts';
import { allPlugins } from '../plugins.ts';

/** What plugins save from outside a view, such as a word they added on their own page. */

/** Whose work could not be saved, by what was thrown. */
const lost = new WeakMap<object, string>();

/**
 * The window waits for it before it goes. When it fails the plugin hears that and can say so. When it
 * does not catch it, the learner hears it from Fairuz.
 */
export async function savedFor<T>(pluginId: string, work: () => Promise<T>): Promise<T> {
  try {
    return await untilSaved(work(), pluginId);
  } catch (err) {
    // Often there is nothing of the plugin in the stack: it only gave data that is none.
    writeDown(err, { pluginId });
    if (typeof err === 'object' && err !== null) lost.set(err, pluginId);
    throw err;
  }
}

/**
 * Tells a plugin what came of something that Fairuz did for it. What goes wrong in there is the
 * plugin's own: it is written down, and what was done stays done.
 */
export function tellPlugin(tell: () => void): void {
  try {
    tell();
  } catch (err) {
    console.error('[fairuz] a plugin could not take what it was told:', err);
    writeDown(err);
  }
}

/** Once, when the window starts. */
export function followLostWork(): void {
  window.addEventListener('unhandledrejection', ({ reason }: { reason: unknown }) => {
    const pluginId = typeof reason === 'object' && reason !== null && lost.get(reason);
    const plugin = pluginId && allPlugins().find(({ id }) => id === pluginId);
    if (!plugin) return;
    const name = i18n._(plugin.name);
    workbenchStore.getState().setGlobalError(
      i18n._(
        msg({
          message: `“${ph({ name })}” could not save something.`,
          comment: '{name} is a plugin of the app, e.g. “Whiteboards”',
        }),
      ),
    );
  });
}
