import { expect, it } from 'vite-plus/test';
import { lookAt } from './covers.ts';

const never = new AbortController().signal;

it('shows the words a text begins with, without its marks', async () => {
  const file = new File(['# كليلة ودمنة\n\nقال دبشليم الملك'], 'book.md');
  expect(await lookAt(file, 'markdown', never)).toEqual({
    cover: null,
    begins: 'كليلة ودمنة\n\nقال دبشليم الملك',
    pageCount: null,
  });
});

it('cuts a long text between two letters', async () => {
  const { begins } = (await lookAt(new File(['é'.repeat(5000)], 'a.txt'), 'text', never))!;
  expect(begins).toBe('é'.repeat(900));
});

it('shows nothing of a text in another encoding, or of a table that is not text', async () => {
  const old = new File([new Uint8Array([0xc7, 0xe1, 0xe3])], 'old.txt');
  expect((await lookAt(old, 'text', never))!.begins).toBeNull();
  expect((await lookAt(new File(['PK'], 'a.xlsx'), 'table', never))!.begins).toBeNull();
});

it('does not open a file that nobody waits for any more, and still can later', async () => {
  const file = new File(['later'], 'a.txt');
  expect(await lookAt(file, 'text', AbortSignal.abort())).toBeNull();
  expect((await lookAt(file, 'text', never))!.begins).toBe('later');
});
