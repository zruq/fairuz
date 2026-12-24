import type { TextSettings, TextStart } from '@fairuz/contracts';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { nextTextSize, USUAL_TEXT } from '../lib/text-style.ts';

/** Far more files than anyone reads at a time. */
const MOST_FILES = 300;

interface FileReading {
  /** Where the learner stopped, whatever the size of the text. */
  left?: TextStart & { page: number };
}

/** How the learner reads text, and where they are in each file. It says nothing they studied. */
interface ReadingPreferences {
  text: TextSettings;
  files: Readonly<Record<string, FileReading>>;
  setText: (text: Partial<TextSettings>) => void;
  stepSize: (direction: 1 | -1) => void;
  keep: (resourceId: string, reading: FileReading) => void;
}

const oneOf = <T extends string>(value: unknown, choices: readonly T[], usual: T): T =>
  choices.includes(value as T) ? (value as T) : usual;

function readText(saved: unknown): TextSettings {
  const { size, spacing, font } = (saved ?? {}) as Partial<TextSettings>;
  return {
    size: typeof size === 'number' && size >= 8 && size <= 96 ? size : USUAL_TEXT.size,
    spacing: oneOf(spacing, ['normal', 'wide', 'extra'], USUAL_TEXT.spacing),
    font: oneOf(font, ['book', 'serif', 'sans'], USUAL_TEXT.font),
  };
}

export const useReadingPreferences = create<ReadingPreferences>()(
  persist(
    (set) => ({
      text: USUAL_TEXT,
      files: {},
      setText: (text) => set((s) => ({ text: { ...s.text, ...text } })),
      stepSize: (direction) =>
        set((s) => ({ text: { ...s.text, size: nextTextSize(s.text.size, direction) } })),
      keep: (resourceId, reading) =>
        set(({ files: { [resourceId]: before, ...others } }) => ({
          // The latest goes last, so that the oldest are dropped.
          files: Object.fromEntries([
            ...Object.entries(others).slice(-(MOST_FILES - 1)),
            [resourceId, { ...before, ...reading }],
          ]),
        })),
    }),
    {
      name: 'fairuz.reading',
      storage: createJSONStorage(() => window.localStorage),
      partialize: ({ text, files }) => ({ text, files }),
      merge: (persisted, current) => {
        const { text, files } = (persisted ?? {}) as Partial<ReadingPreferences>;
        return { ...current, text: readText(text), files: files ?? {} };
      },
    },
  ),
);
