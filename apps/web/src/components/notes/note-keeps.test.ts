// @vitest-environment jsdom
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { describe, expect, it } from 'vite-plus/test';
import {
  copyOf,
  docOf,
  type Json,
  markdownOf,
  noteAtRandom,
  noteSchema,
  random,
  type Random,
} from '../../testing/random-notes.ts';
import { isAsWritten, isTakenBack } from './note-keeps.ts';
import { noteReader } from './note-merge.ts';

/** All that has text or a thing in it, however deep. */
function partsOf(json: readonly Json[], isIt: (one: Json) => boolean): Json[] {
  return json.flatMap((one) => [...(isIt(one) ? [one] : []), ...partsOf(one.content ?? [], isIt)]);
}
const hasMark = (type: string) => (one: Json) =>
  Boolean(one.marks?.some((mark) => mark.type === type)) && /[\p{L}\p{N}]/u.test(one.text ?? '');

/** What a wrong merge could do to a note that the tutor did not mean to change there. */
const DAMAGES: Record<string, (r: Random, note: Json[]) => boolean> = {
  'an underline is gone': (r, note) => {
    const all = partsOf(note, hasMark('underline'));
    if (all.length === 0) return false;
    const one = r.pick(all);
    one.marks = one.marks!.filter(({ type }) => type !== 'underline');
    return true;
  },
  'a link lost its address': (r, note) => {
    const all = partsOf(note, hasMark('link'));
    if (all.length === 0) return false;
    const one = r.pick(all);
    one.marks = one.marks!.filter(({ type }) => type !== 'link');
    return true;
  },
  'a box is no longer ticked': (r, note) => {
    const all = partsOf(note, ({ type, attrs }) => type === 'taskItem' && attrs!.checked === true);
    if (all.length === 0) return false;
    r.pick(all).attrs = { checked: false };
    return true;
  },
  'a sketch has its first size': (r, note) => {
    const all = partsOf(note, ({ type }) => type === 'pluginItem');
    if (all.length === 0) return false;
    Object.assign(r.pick(all).attrs!, { height: 520 });
    return true;
  },
  'a sketch or a picture is gone': (r, note) => {
    const isThing = ({ type }: Json) => type === 'pluginItem' || type === 'noteImage';
    const all = partsOf(note, ({ content }) =>
      Boolean(content?.some(isThing) && content.length > 1),
    );
    if (all.length === 0) return false;
    const one = r.pick(all);
    one.content!.splice(one.content!.findIndex(isThing), 1);
    return true;
  },
  'a word is gone': (r, note) => {
    const all = partsOf(note, ({ text }) => (text ?? '').includes('word'));
    if (all.length === 0) return false;
    r.pick(all).text = 'x';
    return true;
  },
  'a word is there twice': (r, note) => {
    const all = partsOf(note, ({ text }) => (text ?? '').includes('word'));
    if (all.length === 0) return false;
    const one = r.pick(all);
    one.text = `${one.text} ${one.text!.trim()}`;
    return true;
  },
  'two blocks are the wrong way round': (r, note) => {
    const i = r.upTo(note.length - 1);
    const [a, b] = [note[i]!, note[i + 1]!].map((one) =>
      markdownOf([noteSchema.nodeFromJSON(one)]),
    );
    if (!a || !b || a === b) return false;
    [note[i], note[i + 1]] = [note[i + 1]!, note[i]!];
    return true;
  },
  'a list in a list is flat': (r, note) => {
    const isList = ({ type }: Json) => type!.endsWith('List');
    const all = partsOf(
      note,
      (one) => isList(one) && one.content!.some((i) => i.content!.some(isList)),
    );
    if (all.length === 0) return false;
    const list = r.pick(all);
    const at = list.content!.findIndex((one) => one.content!.some(isList));
    const owner = list.content![at]!;
    const inner = owner.content!.find(isList)!;
    owner.content = owner.content!.filter((one) => one !== inner);
    const type = list.content![0]!.type!;
    list.content!.splice(at + 1, 0, ...inner.content!.map((one) => ({ ...one, type })));
    return true;
  },
};

describe('the last look at a change', () => {
  const reader = noteReader(noteSchema);
  const readOf = (markdown: string) => reader.blocks(markdown).map(({ node }) => node);

  it.each(Object.entries(DAMAGES))('sees that %s', (name, damages) => {
    let tried = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const r = random(seed * 15_485_863);
      const json = noteAtRandom(r, true);
      const markdown = markdownOf(docOf(json).children);
      if (!markdown) continue;
      // The tutor only adds a line at the end.
      const line = { type: 'paragraph', content: [{ type: 'text', text: 'More.' }] };
      const wrong = copyOf(json);
      if (!damages(r, wrong)) continue;
      const blocks = {
        markdown: { before: markdown, written: `${markdown}\n\nMore.` },
        before: docOf(json).children,
        read: readOf(markdown),
        written: readOf(`${markdown}\n\nMore.`),
      };
      const is = `${name}, seed ${seed}\n${docOf(json).toString()}`;
      expect(isAsWritten({ ...blocks, after: docOf([...json, line]).children }), is).toBe(true);
      expect(isAsWritten({ ...blocks, after: docOf([...wrong, line]).children }), is).toBe(false);
      tried++;
    }
    expect(tried).toBeGreaterThan(10);
  });

  it('sees a number that is not the one written, but for a list that is only counted anew', () => {
    const isRight = (own: string, markdown: string) => {
      const [before, written] = [readOf(own), readOf(markdown)];
      const says = { before: own, written: markdown };
      return isAsWritten({ markdown: says, before, read: before, written, after: written });
    };
    expect(isRight('21\\. Januar\n\nx', '14. Juli\n21. Januar\n\nx')).toBe(false);
    expect(isRight('x', '9. November\n2. Dezember')).toBe(false);
    expect(isRight('x', '9. November\n10. Dezember\n\nx')).toBe(true);
    expect(isRight('x', '1. a\n1. b\n1. c')).toBe(true);
    expect(isRight('1. a\n2. b\n3. c', '1. a\n3. c')).toBe(true);
    expect(isRight('1. a\n2. b\n3. c', '1. a\n2. [x] b\n3. c')).toBe(true);
  });

  it('at one that is taken back sees what is missing, and what is the wrong way round', () => {
    const [first, second, mine, short] = ['First.', 'Second.', 'Mine.', 'Short.'].map((text) =>
      noteSchema.nodeFromJSON({ type: 'paragraph', content: [{ type: 'text', text }] }),
    ) as [ProseMirrorNode, ProseMirrorNode, ProseMirrorNode, ProseMirrorNode];
    const isBack = (after: ProseMirrorNode[]) =>
      isTakenBack({
        now: [short, mine],
        after,
        put: [short],
        out: [first, second],
        isInPlace: true,
      });
    expect(isBack([first, second, mine])).toBe(true);
    expect(isBack([second, first, mine])).toBe(false);
    expect(isBack([first, mine])).toBe(false);
    expect(isBack([first, second])).toBe(false);
  });
});
