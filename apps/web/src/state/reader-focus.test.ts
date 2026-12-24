import type { StepTarget } from '@fairuz/contracts';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { useReaderFocus } from './reader-focus.ts';

const passage = { firstWords: 'A group is' };
const definition: StepTarget = { kind: 'pdf', id: 'artin', page: 42, passage };
const note: StepTarget = { kind: 'note', id: 'n1' };

const focus = () => useReaderFocus.getState();
const shownIn = () => Object.keys(focus().passages);

beforeEach(() => useReaderFocus.setState({ passages: {}, passagesTurnId: null }));

describe('the passage the tutor is showing', () => {
  it('stays while its page is on screen and ends when that page is scrolled away', () => {
    focus().showItem(definition, 't1');
    // The tab was on another page and is still on its way.
    focus().pagesShown('artin', { first: 7, last: 8 });
    expect(focus().passages.artin).toMatchObject({ page: 42, text: passage });
    focus().pagesShown('artin', { first: 41, last: 42 });
    focus().pagesShown('lang', { first: 3, last: 3 });
    expect(shownIn()).toEqual(['artin']);
    focus().pagesShown('artin', { first: 43, last: 44 });
    focus().pagesShown('artin', { first: 42, last: 43 });
    expect(shownIn()).toEqual([]);
  });

  it('ends when the learner clicks the page', () => {
    focus().showItem(definition, 't1');
    focus().endPassage('lang');
    expect(shownIn()).toEqual(['artin']);
    focus().endPassage('artin');
    expect(shownIn()).toEqual([]);
  });

  it('gives way to where a link leads, which ends by itself', () => {
    focus().showItem(definition, 't1');
    expect(focus().passages.artin?.isBrief).toBe(false);
    focus().showSource('lang', 5, { firstWords: 'A list is' });
    expect(shownIn()).toEqual(['lang']);
    expect(focus().passages.lang).toMatchObject({ page: 5, isBrief: true });
    // The reader gets narrower as the link is followed, before it goes to the page.
    focus().pagesShown('lang', { first: 2, last: 5 });
    focus().pagesShown('lang', { first: 2, last: 3 });
    expect(shownIn()).toEqual(['lang']);
    // Only the page is known.
    focus().showSource('lang', 6, null);
    expect(shownIn()).toEqual([]);
  });

  it('is a drawing when the tutor drew there, and ends like a passage', () => {
    const page = { kind: 'pdf', id: 'artin', page: 42 } as const;
    focus().showItem({ ...page, drawing: 'd', passage }, 't1');
    expect(focus().passages.artin).toMatchObject({ page: 42, text: { drawings: [{ id: 'd' }] } });
    const { request } = focus().passages.artin!;
    // Shown again, it is drawn anew.
    focus().showItem({ ...page, drawing: 'd' });
    expect(focus().passages.artin!.request).toBeGreaterThan(request);
    // Another one of the same reply on the same page stands beside it, and on another page alone.
    const ids = () => {
      const { text } = focus().passages.artin!;
      return 'drawings' in text ? text.drawings.map(({ id }) => id) : null;
    };
    focus().showItem({ ...page, drawing: 'e' }, 't2');
    focus().showItem({ ...page, drawing: 'f' }, 't2');
    expect(ids()).toEqual(['e', 'f']);
    focus().showItem({ ...page, page: 50, drawing: 'g' }, 't2');
    expect(ids()).toEqual(['g']);
    focus().endPassage('artin');
    expect(shownIn()).toEqual([]);
  });

  it('ends when a later reply opens something else', () => {
    focus().showItem(definition, 't1');
    focus().showItem(note, 't2');
    expect(shownIn()).toEqual([]);
  });

  it('stays when the same reply opens something beside it', () => {
    focus().showItem(definition, 't1');
    focus().showItem(note, 't1');
    focus().showItem({ ...definition, id: 'lang' }, 't1');
    expect(shownIn()).toEqual(['artin', 'lang']);
    // The same PDF, this time only to a page.
    focus().showItem({ kind: 'pdf', id: 'artin', page: 50 }, 't1');
    expect(shownIn()).toEqual(['lang']);
  });

  it('is shown again, as a new request, from the step in the reply', () => {
    focus().showItem(definition, 't1');
    const first = focus().passages.artin?.request;
    focus().endPassage('artin');
    focus().showItem(definition);
    expect(focus().passages.artin?.request).not.toBe(first);
  });
});

describe('the matches of a search', () => {
  it('take the place of a passage, and end when the page is turned', () => {
    focus().showItem(definition, 't1');
    focus().showMatches('lang', 9, 'subgroup');
    expect(shownIn()).toEqual(['lang']);
    expect(focus().passages.lang).toMatchObject({ page: 9, text: { query: 'subgroup' } });
    focus().pagesShown('lang', { first: 8, last: 9 });
    focus().pagesShown('lang', { first: 10, last: 11 });
    expect(shownIn()).toEqual([]);
  });
});

describe('words to be remembered', () => {
  const place = { resourceId: 'artin', page: 42, words: 'six years' };

  it('stay covered whatever else is shown, until what asks for them lets go', () => {
    useReaderFocus.setState({ covers: {} });
    focus().cover('m1', place);
    focus().cover('m2', { ...place, page: 50 });
    focus().showSource('artin', 42, passage);
    focus().showMatches('artin', 42, 'six');
    focus().pagesShown('artin', { first: 42, last: 42 });
    focus().pagesShown('artin', { first: 1, last: 2 });
    focus().endPassage('artin');
    focus().showWords(place, false);
    expect(Object.keys(focus().covers)).toEqual(['m1', 'm2']);
    focus().uncover('m1');
    expect(Object.keys(focus().covers)).toEqual(['m2']);
  });
});
