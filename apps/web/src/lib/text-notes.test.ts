// @vitest-environment jsdom
import { describe, expect, it } from 'vite-plus/test';
import { isNoteSign, noteAt } from './text-notes.ts';

const link = (html: string): boolean => {
  document.body.innerHTML = html;
  return isNoteSign(document.querySelector('a')!);
};

describe('footnotes', () => {
  it('knows a sign for a note from other links', () => {
    expect(link('<p>As he said.<a href="#n1"><sup>1</sup></a></p>')).toBe(true);
    expect(link('<p>As he said <a href="#n1">[12]</a> then.</p>')).toBe(true);
    expect(link('<p>As he said<a href="#n1">*</a></p>')).toBe(true);
    expect(link('<p><a href="#n1" epub:type="noteref">see note</a></p>')).toBe(true);
    expect(link('<p>See <a href="#c2">chapter 2</a></p>')).toBe(false);
    expect(link('<p>In <a href="#y">19845</a></p>')).toBe(false);
  });

  it('does not take the way back from a note for one', () => {
    expect(link('<li id="n1"><a href="#r1">1</a> The note.</li>')).toBe(false);
    expect(link('<li>The note. <a href="#r1" role="doc-backlink">1</a></li>')).toBe(false);
  });

  const note = (html: string): string | undefined => {
    document.body.innerHTML = html;
    return noteAt(document.querySelector('#n')!)?.textContent?.trim();
  };
  it('finds all of a note, wherever its name is', () => {
    expect(note('<ol><li id="n">The first note.</li><li>Another.</li></ol>')).toBe(
      'The first note.',
    );
    expect(note('<p><a id="n">1</a> What it says.</p><p>Another.</p>')).toBe('1 What it says.');
    expect(note('<div><p id="n">1</p><p>What it says.</p></div>')).toBe('1What it says.');
    expect(note('<aside role="doc-footnote"><p id="n">What it says.</p><p>More.</p></aside>')).toBe(
      'What it says.More.',
    );
  });

  it('leaves chapters and headings to be gone to', () => {
    expect(note('<h2 id="n">Notes</h2>')).toBeUndefined();
    expect(note('<section id="n"><h2>Two</h2><p>Text.</p></section>')).toBeUndefined();
    expect(note(`<div id="n">${'word '.repeat(1000)}</div>`)).toBeUndefined();
  });
});
