import { describe, expect, it } from 'vite-plus/test';
import { begunItem } from '../../testing/plan-items.ts';
import { workedOn } from './current-work.ts';

const item = (id: string, more: object = {}) =>
  begunItem({
    id,
    kind: 'practice',
    title: id,
    work: { at: 0, threadId: `chat of ${id}` },
    ...more,
  });
const parts = [item('a'), item('b'), item('done', { doneOn: '2026-12-24' })];

const at = (onScreen: string[], last: string | null = null) => {
  const work = workedOn(parts, onScreen, last);
  return work && [work.partId, work.isChatOnScreen];
};

describe('workedOn', () => {
  it('is the part whose chat is on screen', () => {
    expect(at(['other', 'chat of a'])).toEqual(['a', true]);
    expect(at(['chat of b'], 'chat of a')).toEqual(['b', true]);
    expect(at(['other'])).toBeNull();
  });

  it('stays while another chat, or none, is on screen', () => {
    expect(at(['other'], 'chat of a')).toEqual(['a', false]);
    expect(at([], 'chat of a')).toEqual(['a', false]);
    expect(at(['chat of done'], 'chat of a')).toEqual(['a', false]);
  });

  it('shows a done part only with its chat', () => {
    expect(at(['chat of done'], 'chat of done')).toEqual(['done', true]);
    expect(at(['other'], 'chat of done')).toBeNull();
  });
});
