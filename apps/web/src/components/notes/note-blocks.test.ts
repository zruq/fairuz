import { describe, expect, it } from 'vite-plus/test';
import { kindsOf } from '../../plugins/plugins.ts';
import { flashcards } from '../../plugins/testing/deck.tsx';
import { whiteboards } from '../../plugins/testing/ours.ts';
import { blockCommands, filterBlockCommands } from './note-blocks.ts';

const kinds = kindsOf([whiteboards, flashcards]);
const ids = (query: string) => filterBlockCommands(query, kinds).map((c) => c.id);

describe('filterBlockCommands', () => {
  it('lists every block for an empty query', () => {
    expect(ids('')).toEqual(blockCommands(kinds).map((c) => c.id));
  });

  it('ranks label matches above keyword matches', () => {
    expect(ids('cit')[0]).toBe('citation');
    expect(ids('eq')).toEqual(['equation', 'inline-equation']);
  });

  it('matches multi-word labels and keywords', () => {
    expect(ids('heading 2')).toEqual(['h2']);
    expect(ids('todo')).toEqual(['checklist']);
    expect(ids('latex')).toContain('equation');
  });

  it('finds sketch by sketch, draw, and excalidraw', () => {
    expect(ids('sketch')[0]).toBe('whiteboards/board');
    expect(ids('draw')).toContain('whiteboards/board');
    expect(ids('excalidraw')).toContain('whiteboards/board');
  });

  it('offers only what the plugins that are on can put in a note', () => {
    const sketch = 'whiteboards/board';
    const all = ids('');
    // With the diagrams.
    expect(all[all.indexOf('diagram') + 1]).toBe(sketch);
    // A kind that is not for notes is never offered.
    expect(all.filter((id) => id.includes('/'))).toEqual([sketch]);
    expect(blockCommands([]).map((c) => c.id)).toEqual(all.filter((id) => id !== sketch));
  });

  it('returns nothing for an unknown query', () => {
    expect(ids('zzz')).toEqual([]);
  });
});
