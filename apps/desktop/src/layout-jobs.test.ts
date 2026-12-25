import { EventEmitter } from 'node:events';
import { PagePainterRequestSchema } from '@fairuz/contracts';
import { describe, expect, it, vi } from 'vite-plus/test';
import { serveLayoutJobs } from './layout-jobs.ts';

const job = (id: string, scale = 1) => ({
  kind: 'page_painter.request',
  id,
  folder: '/job',
  files: {},
  work: { kind: 'paint', source: 'a.html', width: 560, scale, longest: 2400, least: 0 },
});

describe('what the server asks to have laid out', () => {
  it('is always answered, in order, also when it fails or makes no sense', async () => {
    const replies: object[] = [];
    const server = Object.assign(new EventEmitter(), {
      connected: true,
      send: (reply: object) => replies.push(reply),
    });
    serveLayoutJobs(server as never, {
      request: 'page_painter.request',
      reply: 'page_painter.reply',
      schema: PagePainterRequestSchema,
      run: async ({ id }) => {
        if (id === 'bad') throw new Error('It crashed');
        return { unseen: [] };
      },
    });
    for (const message of [job('a'), job('bad'), job('huge', 26), { kind: 'another' }, null]) {
      server.emit('message', message);
    }
    server.emit('message', job('b'));
    await vi.waitFor(() => expect(replies).toHaveLength(4));
    expect(replies).toMatchObject([
      { id: 'huge', error: expect.stringContaining('Not a job') },
      { kind: 'page_painter.reply', id: 'a', error: null, unseen: [] },
      { id: 'bad', error: 'Error: It crashed' },
      { id: 'b', error: null },
    ]);
  });
});
