import { randomUUID } from 'node:crypto';
import type {
  LaterWork,
  PluginItem,
  PluginToolAnswer,
  PluginToolCall,
  RpcServerEvent,
  SavePluginToolInputSchema,
} from '@fairuz/contracts';
import type { z } from 'zod';

/** A window that runs the tools of plugins. */
export interface ToolWindow {
  send: (event: RpcServerEvent) => void;
}

export interface PluginToolCallTimes {
  /** For a window to come, such as one that is loading again. */
  windowMs: number;
  /** For its answer. A page that is stuck gives none, and a tool can have a lot to try out. */
  answerMs: number;
}

const DEFAULT_TIMES: PluginToolCallTimes = { windowMs: 5_000, answerMs: 60_000 };

const NO_WINDOW =
  'The window of Fairuz is closed, so nothing was done. Go on without it, and tell the learner.';
const WINDOW_GONE =
  'The window of Fairuz was closed or loaded again before this was done. Nothing was changed. You can try once more.';
const NO_ANSWER = 'Fairuz took too long. Nothing was changed. You can try once more.';
const STOPPED = 'Stopped. Nothing was changed.';
/** For a call that ended after it had saved something, by why it ended. */
const AFTER_SAVING: Record<string, string> = {
  [WINDOW_GONE]:
    'What it changed is saved, but the window of Fairuz was closed or loaded again before it was done.',
  [NO_ANSWER]: 'What it changed is saved, but then it took too long, so the rest did not happen.',
  [STOPPED]: 'What it changed is saved. It was stopped before it was done.',
};

/** What a tool made, and where it goes. */
export type MadeByTool = Omit<z.output<typeof SavePluginToolInputSchema>, 'callId'>;

/** Saves it, or says what it needs before that. */
export type SaveMade = (made: MadeByTool) => { item: PluginItem } | { later: LaterWork };

interface OpenCall {
  window: ToolWindow;
  save: SaveMade;
  /** Saved at most once, and only while the call is open. */
  saved: PluginItem | null;
  /** Why the last save was not taken, for the tutor: the window only gets a code. */
  refusal: string | null;
  end: (outcome: PluginToolAnswer | { gone: string }) => void;
}

export interface PluginToolOutcome {
  saved: PluginItem | null;
  answer: PluginToolAnswer;
}

/**
 * Has the window run the tools of plugins, whose code is only there, and makes sure that a call
 * changes something once or not at all: the window saves under the name of its call, and that is
 * taken only while somebody waits for it.
 */
export class PluginToolCalls {
  private readonly times: PluginToolCallTimes;
  /** The one that came last is used. */
  private readonly windows = new Set<ToolWindow>();
  private readonly open = new Map<string, OpenCall>();
  private readonly waiting = new Set<() => void>();

  constructor(times: Partial<PluginToolCallTimes> = {}) {
    this.times = { ...DEFAULT_TIMES, ...times };
  }

  serve(window: ToolWindow): void {
    this.windows.delete(window);
    this.windows.add(window);
    for (const go of this.waiting) go();
  }

  /** Its connection closed: what it was doing is over. */
  leave(window: ToolWindow): void {
    this.windows.delete(window);
    for (const call of this.open.values()) {
      if (call.window === window) call.end({ gone: WINDOW_GONE });
    }
  }

  async run(
    call: Omit<PluginToolCall, 'callId'>,
    save: SaveMade,
    signal?: AbortSignal,
  ): Promise<PluginToolOutcome> {
    const window = await this.window(signal);
    if (signal?.aborted) throw new Error(STOPPED);
    if (!window) throw new Error(NO_WINDOW);
    const callId = `ptc_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
    const { promise, resolve } = Promise.withResolvers<PluginToolAnswer | { gone: string }>();
    const entry: OpenCall = { window, save, saved: null, refusal: null, end: resolve };
    this.open.set(callId, entry);
    const stop = () => resolve({ gone: STOPPED });
    const timer = setTimeout(() => resolve({ gone: NO_ANSWER }), this.times.answerMs);
    signal?.addEventListener('abort', stop, { once: true });
    try {
      window.send({ kind: 'pluginTool.called', call: { callId, ...call } });
      const outcome = await promise;
      if (!('gone' in outcome)) {
        const isRefused = !outcome.ok && entry.refusal !== null;
        const answer = isRefused ? { ...outcome, error: entry.refusal! } : outcome;
        return { saved: entry.saved, answer };
      }
      // It may still be at it.
      if (this.windows.has(window)) window.send({ kind: 'pluginTool.stopped', callId });
      // What is saved is saved, whatever became of the rest.
      if (entry.saved === null) throw new Error(outcome.gone);
      return { saved: entry.saved, answer: { ok: false, error: AFTER_SAVING[outcome.gone]! } };
    } finally {
      this.open.delete(callId);
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    }
  }

  /** Runs in one go with the check, so that a call can't end in between. */
  save(callId: string, made: MadeByTool): ReturnType<SaveMade> {
    const call = this.open.get(callId);
    if (!call) throw new Error('Nobody waits for this any more, so it was not saved.');
    if (call.saved !== null) throw new Error('A tool saves once in a call.');
    try {
      const done = call.save(made);
      if ('item' in done) call.saved = done.item;
      return done;
    } catch (err) {
      call.refusal = err instanceof Error ? err.message : String(err);
      throw err;
    }
  }

  finish(callId: string, answer: PluginToolAnswer): void {
    this.open.get(callId)?.end(answer);
  }

  private async window(signal?: AbortSignal): Promise<ToolWindow | null> {
    const latest = () => [...this.windows].at(-1) ?? null;
    if (latest() || signal?.aborted) return latest();
    const { promise, resolve } = Promise.withResolvers<void>();
    const go = () => resolve();
    const timer = setTimeout(go, this.times.windowMs);
    this.waiting.add(go);
    signal?.addEventListener('abort', go, { once: true });
    await promise;
    clearTimeout(timer);
    this.waiting.delete(go);
    signal?.removeEventListener('abort', go);
    return latest();
  }
}
