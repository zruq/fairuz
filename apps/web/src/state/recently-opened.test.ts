// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { keepOrder, useRecentlyOpened } from './recently-opened.ts';

describe('the order of a list in the sidebar', () => {
  it('stays when what is in sight is opened again, and has what is new first', () => {
    expect(keepOrder(['a', 'b', 'c'], ['c', 'a', 'b'])).toEqual(['a', 'b', 'c']);
    expect(keepOrder(['a', 'b', 'c'], ['d', 'c', 'a'])).toEqual(['d', 'a', 'c']);
    expect(keepOrder([], ['b', 'a'])).toEqual(['b', 'a']);
  });
});

describe('what was opened', () => {
  beforeEach(() => useRecentlyOpened.setState({ byProject: {} }));
  const { opened, forget } = useRecentlyOpened.getState();
  const keys = (projectId: string) =>
    Object.keys(useRecentlyOpened.getState().byProject[projectId] ?? {});

  it('is kept for each project, the last ones of many', () => {
    for (let i = 10; i < 60; i++) opened('p', `note:${i}`, `2026-12-27T10:${i}:00.000Z`);
    opened('q', 'note:x');
    expect(keys('p')).toHaveLength(40);
    expect(keys('p')[0]).toBe('note:59');
    expect(keys('p')).not.toContain('note:19');
    expect(keys('q')).toEqual(['note:x']);
  });

  it('goes with its project', () => {
    opened('p', 'note:1');
    forget('p');
    expect(keys('p')).toEqual([]);
  });
});
