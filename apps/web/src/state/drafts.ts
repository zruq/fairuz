import { z } from 'zod';
import { create } from 'zustand';

/**
 * What the learner wrote and has not sent or saved, by what it belongs to. It is kept outside of what
 * shows it, which gives way to a chat or a file without asking, and it is there after a restart.
 */
export function createDrafts<Draft>(key: string, schema: z.ZodType<Draft>) {
  const read = (): Record<string, Draft> => {
    try {
      const stored: unknown = JSON.parse(window.localStorage.getItem(key) ?? '{}');
      return z.record(z.string(), schema).parse(stored);
    } catch {
      return {};
    }
  };
  const useDrafts = create<Record<string, Draft>>()(read);
  useDrafts.subscribe((drafts) => {
    try {
      window.localStorage.setItem(key, JSON.stringify(drafts));
    } catch {
      // Without storage, a draft is gone after a restart.
    }
  });
  return useDrafts;
}
