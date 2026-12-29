import { afterEach, expect, it, vi } from 'vite-plus/test';
import { copyPicture } from './copy-picture.ts';

const write = vi.fn(async (_items: { data: Record<string, Blob> }[]) => undefined);
class ClipboardItem {
  readonly data: Record<string, Blob>;
  constructor(data: Record<string, Blob>) {
    this.data = data;
  }
}
vi.stubGlobal('ClipboardItem', ClipboardItem);
vi.stubGlobal('navigator', { clipboard: { write } });
afterEach(() => write.mockClear());

it('copies the picture and nothing of its address', async () => {
  const png = new Blob(['png'], { type: 'image/png' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(png)),
  );
  await copyPicture('http://127.0.0.1:4000/drawings/1?token=secret');
  const [item] = write.mock.calls[0]![0];
  expect(Object.keys(item!.data)).toEqual(['image/png']);
  expect(await item!.data['image/png']!.text()).toBe('png');
});

it('leaves the clipboard alone when there is no picture', async () => {
  vi.stubGlobal(
    'fetch',
    // Also when what came instead says that it is one.
    vi.fn(async () => new Response(new Blob(['gone'], { type: 'image/png' }), { status: 404 })),
  );
  await expect(copyPicture('http://127.0.0.1:4000/drawings/1')).rejects.toThrow('404');
  expect(write).not.toHaveBeenCalled();
});
