import type { MessageStep } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { marksOf } from './marks-of-reply.ts';

describe('marks of a reply', () => {
  it('are gathered by file, each passage once', () => {
    const step = (resourceId: string, ...cropIds: string[]): MessageStep => ({
      toolName: 'mark_passages',
      isError: false,
      marked: { resourceId, cropIds },
    });
    const read: MessageStep = { toolName: 'read_pdf_page', isError: false };
    expect(
      marksOf([read, step('book', 'a', 'b'), step('exam', 'c'), step('book', 'b', 'd')]),
    ).toEqual([
      { resourceId: 'book', cropIds: ['a', 'b', 'd'], areComments: false },
      { resourceId: 'exam', cropIds: ['c'], areComments: false },
    ]);
    expect(marksOf([read])).toEqual([]);
    const said = { ...step('book', 'e'), toolName: 'comment_on_passages' };
    expect(marksOf([step('book', 'a'), said])).toEqual([
      { resourceId: 'book', cropIds: ['a'], areComments: false },
      { resourceId: 'book', cropIds: ['e'], areComments: true },
    ]);
  });
});
