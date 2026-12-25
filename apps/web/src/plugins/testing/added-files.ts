import { vi } from 'vite-plus/test';
import type { PluginCode } from '../../../../server/src/plugins/plugin-code.ts';

/**
 * Has the window load the files of added plugins, for tests: jsdom loads nothing, so this stands
 * here for the desktop shell and the server. Returns what was asked for, in order.
 */
export function serveFiles(codeOf: (pluginId: string) => PluginCode | undefined): string[] {
  const asked: string[] = [];
  vi.spyOn(document.head, 'append').mockImplementation((...elements) => {
    for (const element of elements as Array<HTMLScriptElement | HTMLLinkElement>) {
      const url = new URL('src' in element ? element.src : element.href);
      asked.push(`${url.hostname}${url.pathname}${url.search}`);
      queueMicrotask(() => {
        try {
          if ('src' in element) {
            const script = codeOf(url.hostname)!.scriptOf(url.pathname.slice(1))!;
            // oxlint-disable-next-line no-eval -- That is what a script tag does.
            (0, eval)(`${script}\n//# sourceURL=${element.src}`);
          }
          element.dispatchEvent(new Event('load'));
        } catch {
          element.dispatchEvent(new Event('error'));
        }
      });
    }
  });
  return asked;
}
