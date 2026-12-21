import { expect, it } from 'vite-plus/test';
import { aboutWithout, aboutWritten, NOTE_ABOUT_FILES_TOOL } from './about-file.ts';
import type { AboutChange, MessageStep } from './domain.ts';

const noted = (files: Array<[string, string]>, isError = false): MessageStep => ({
  toolName: NOTE_ABOUT_FILES_TOOL,
  isError,
  input: { files: files.map(([resourceId, about]) => ({ resourceId, about })) },
});

it('is the last word of a reply on each file, where that is another', () => {
  const steps = [
    noted([
      ['a', 'One.'],
      ['b', 'Same.'],
    ]),
    noted([['a', 'Two.']]),
    noted([['a', 'Refused.']], true),
  ];
  const before: Record<string, string> = { a: 'Zero.', b: 'Same.' };
  expect(aboutWritten(steps, (id) => before[id] ?? '')).toEqual([
    { resourceId: 'a', from: 'Zero.', to: 'Two.' },
  ]);
});

it('goes with its replies, unless it was written over since', () => {
  const reply = (...aboutChanges: AboutChange[]) => ({
    steps: [{ toolName: NOTE_ABOUT_FILES_TOOL, isError: false, aboutChanges }],
  });
  const replies = [
    reply({ resourceId: 'a', from: '', to: 'One.' }, { resourceId: 'b', from: '', to: 'B.' }),
    { steps: [] },
    reply({ resourceId: 'a', from: 'One.', to: 'Two.' }),
  ];
  const now: Record<string, string> = { a: 'Two.', b: 'Something else.' };
  expect([...aboutWithout(replies, (id) => now[id])]).toEqual([['a', '']]);
  expect([...aboutWithout(replies.slice(2), (id) => now[id])]).toEqual([['a', 'One.']]);
});
