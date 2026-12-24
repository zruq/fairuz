import {
  type PageStep,
  type PageTryReply,
  PageTryReplySchema,
  type PageTryRequest,
  type PageTryResult,
  type PageTryStop,
} from '@fairuz/contracts';
import { type ParentChannel, shellChannel } from '../shell-channel.ts';

export interface TryJob {
  address: string;
  steps: PageStep[];
  width: number;
}

/**
 * Opens an interactive page out of sight and uses it. Null when the desktop app closed meanwhile.
 * Once `signal` aborts, the window for it is free for the next one.
 */
export type PageTryer = (job: TryJob, signal: AbortSignal) => Promise<PageTryResult | null>;

/** Has the desktop app try interactive pages; undefined when the server runs on its own. */
export function desktopPageTryer(
  parent: ParentChannel<PageTryRequest | PageTryStop> = process,
): PageTryer | undefined {
  const ask = shellChannel<PageTryRequest | PageTryStop, PageTryReply>(parent, PageTryReplySchema);
  if (!ask) return undefined;
  return async (job, signal) => {
    let id = '';
    const asked = ask((given) => {
      id = given;
      return { kind: 'page_try.request', id, ...job };
    });
    const stop = () => parent.send?.({ kind: 'page_try.stop', id }, () => {});
    signal.addEventListener('abort', stop, { once: true });
    try {
      return (await asked)?.result ?? null;
    } finally {
      signal.removeEventListener('abort', stop);
    }
  };
}
