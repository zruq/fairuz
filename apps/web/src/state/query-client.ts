import {
  hashKey,
  MutationCache,
  QueryCache,
  QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { msg } from '@lingui/core/macro';
import { i18n } from '../i18n/i18n.ts';
import { RpcError } from '../lib/server-messages.ts';
import { queryKeys } from './query-keys.ts';
import { workbenchStore } from './workbench-store.ts';

declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: {
      /** Set when the calling form/dialog displays its own inline error message. */
      suppressGlobalError?: boolean;
    };
    queryMeta: {
      /** What answers is a program on the computer that is started for it, which can take seconds. */
      startsProgram?: boolean;
      /** Set when the calling view renders its own inline query error state (e.g. PdfReader). */
      suppressGlobalError?: boolean;
    };
  }
}

/**
 * A chat can be deleted, with its project, while a message still waits in it. Nobody asked to
 * see that chat: what was kept for it goes, without a word.
 */
function forgetsGoneChat(error: unknown, queryKey: QueryKey): boolean {
  if (!(error instanceof RpcError) || error.notice.code !== 'chat_not_found') return false;
  const { queuedMessages, clearThreadState } = workbenchStore.getState();
  const chat = Object.keys(queuedMessages).find(
    (threadId) => hashKey(queryKeys.threadDetail(threadId)) === hashKey(queryKey),
  );
  if (chat) clearThreadState(chat);
  return chat !== undefined;
}

/**
 * Local-loopback QueryClient defaults:
 * - Requests run whether or not the computer is online: the server is on 127.0.0.1. By default
 *   TanStack Query would hold them, and the learner's edits, until the network is back.
 * - Zero retries on 127.0.0.1 RPC/HTTP errors so local failures surface immediately.
 * - Conservative staleTime (15s) since mutations and WS push events actively sync/invalidate caches.
 * - Global QueryCache + MutationCache `onError` route unhandled read/write failures to the
 *   workbench error banner so neither failed actions nor failed data loads go silent.
 */
export function createAppQueryClient(options?: {
  onError?: (message: string) => void;
  onMutationError?: (message: string) => void;
}) {
  const reportError =
    options?.onError ??
    options?.onMutationError ??
    ((message: string) => {
      workbenchStore.getState().setGlobalError(message);
    });

  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (query.meta?.suppressGlobalError || forgetsGoneChat(error, query.queryKey)) {
          return;
        }
        const message = error instanceof Error ? error.message : i18n._(msg`Failed to load data`);
        reportError(message);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        if (mutation.options.meta?.suppressGlobalError) {
          return;
        }
        const message = error instanceof Error ? error.message : i18n._(msg`Action failed`);
        reportError(message);
      },
    }),
    defaultOptions: {
      queries: {
        networkMode: 'always',
        staleTime: 15_000,
        gcTime: 5 * 60_000,
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      mutations: {
        networkMode: 'always',
        retry: false,
      },
    },
  });
}
