// @vitest-environment jsdom
import { asTheNoteWrites, markdownParts, type NoteSwap } from '@fairuz/contracts';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { describe, expect, it } from 'vite-plus/test';
import {
  copyOf,
  docOf,
  DOINGS,
  type Json,
  markdownOf,
  noteAtRandom,
  noteSchema,
  paragraphOf,
  random,
  type Random,
} from '../../testing/random-notes.ts';
import { canTakeBack, takeBackChanges, writeInNote } from './note-changes.ts';
import { noteReader } from './note-merge.ts';

/** How many notes are tried for each thing. `NOTES_AT_RANDOM=2000` looks further. */
const TRIES = Number(process.env.NOTES_AT_RANDOM ?? 40);
const say = (line: string) => {
  if (process.env.NOTES_AT_RANDOM) process.stderr.write(`${line}\n`);
};
const KINDS = [
  ['plain', false],
  ['rich', true],
] as const;

function write(doc: ProseMirrorNode, replaces: string, markdown: string, turnId = 'turn_1') {
  const { tr } = EditorState.create({ doc });
  const place = { replaces, orAtEnd: false };
  const [written] = writeInNote(
    tr,
    [{ id: 'npa_1', turnId, markdown, place }],
    noteReader(noteSchema),
  );
  const error = 'error' in written! ? written.error : null;
  // As it is saved and read again.
  const swap = 'swap' in written! ? copyOf(written.swap) : null;
  return { doc: tr.doc, isChanged: tr.docChanged, error, swap };
}
/** Empty lines say nothing, and stay where they were. */
const saying = (doc: ProseMirrorNode) =>
  doc.children.filter((node) => markdownOf([node])).map((node) => node.toString());
const isSame = (a: ProseMirrorNode, b: ProseMirrorNode) => {
  const [x, y] = [a, b].map((doc) => doc.children.filter((node) => markdownOf([node])));
  return x!.length === y!.length && x!.every((node, i) => node.eq(y![i]!));
};

describe.each(KINDS)('a %s note written anew', (kind, isRich) => {
  /** One of these can be refused more often: what is under it can't always be told apart. */
  const mostRefused = (name: string) => (name.startsWith('an item moves') ? 0.08 : 0.05);

  it.each(Object.entries(DOINGS))(
    '%s: only that, and undone exactly',
    (name, does) => {
      let [tried, refused] = [0, 0];
      for (let seed = 1; seed <= TRIES; seed++) {
        const r = random(seed * 7919);
        const json = noteAtRandom(r, isRich);
        const next = copyOf(json);
        let fresh = 0;
        if (!does(r, next, () => `fresh${++fresh}`)) continue;
        const [doc, wanted] = [docOf(json), docOf(next)];
        const [was, now] = [markdownOf(doc.children), markdownOf(wanted.children)];
        if (was === now || !was || !now) continue;
        tried++;
        const t = write(doc, was, now);
        const is = `${kind}, ${name}, seed ${seed}\n${doc.toString()}`;
        if (t.error) {
          expect(t.error, is).toContain('without losing');
          expect(t.isChanged, is).toBe(false);
          refused++;
          continue;
        }
        expect(saying(t.doc), is).toEqual(saying(wanted));
        expect(isSame(t.doc, wanted), is).toBe(true);

        const back = EditorState.create({ doc: t.doc }).tr;
        const swaps = t.swap ? [t.swap] : [];
        expect(takeBackChanges(back, swaps, canTakeBack(t.doc, swaps)), is).toEqual({
          atEnd: 0,
          isLeft: false,
        });
        expect(back.doc.eq(doc), `undone: ${is}\n${back.doc.toString()}`).toBe(true);
        // Place by place as well, as when they wrote something at the end since.
        const more = EditorState.create({ doc: t.doc }).tr;
        more.insert(more.doc.content.size, noteSchema.nodeFromJSON(paragraphOf('Mine.')));
        const byPlace = EditorState.create({ doc: more.doc }).tr;
        const taken = takeBackChanges(byPlace, swaps, canTakeBack(more.doc, swaps));
        if (!taken.isLeft) {
          const expected = docOf([...json, paragraphOf('Mine.')]);
          expect(isSame(byPlace.doc, expected), `by place: ${is}\n${byPlace.doc.toString()}`).toBe(
            true,
          );
        }
      }
      say(`${kind}, ${name}: ${tried} tried, ${refused} refused`);
      expect(tried).toBeGreaterThan(0);
      expect(refused).toBeLessThanOrEqual(Math.max(1, tried * mostRefused(name)));
    },
    120_000,
  );
});

describe.each(KINDS)('a %s note written anew without a backslash', (kind, isRich) => {
  const bare = (markdown: string) =>
    markdownParts(markdown)
      .map(({ kind: is, raw }) => (is === 'text' ? raw.replace(/\\(?=[!-/:-@[-`{-~])/g, '') : raw))
      .join('');
  const linesIn = (doc: ProseMirrorNode) => {
    const lines: string[] = [];
    doc.descendants((node) => {
      if (node.isTextblock && node.childCount > 0) lines.push(node.toString());
    });
    return lines;
  };

  it('changes only what is different', () => {
    let [tried, refused] = [0, 0];
    for (let seed = 1; seed <= TRIES * 4; seed++) {
      const r = random(seed * 32_452_867);
      const json = noteAtRandom(r, isRich);
      const next = copyOf(json);
      if (!r.pick(Object.values(DOINGS))(r, next, () => 'fresh1')) continue;
      const [doc, wanted] = [docOf(json), docOf(next)];
      const [was, now] = [markdownOf(doc.children), markdownOf(wanted.children)];
      if (was === now || !was || !now) continue;
      // Struck out from a `~` on, this begins code, and all that follows is in it.
      if (/^[ >]*~~~/m.test(bare(now))) continue;
      tried++;
      // As the server gives it to the editor.
      const t = write(doc, was, asTheNoteWrites(was, bare(now)).markdown);
      const is = `${kind}, seed ${seed}\n${was}\n=>\n${bare(now)}\n${t.doc.toString()}`;
      if (t.error) {
        expect(t.isChanged, is).toBe(false);
        refused++;
        continue;
      }
      // Each line that was meant to stay is there as it was.
      const [before, after] = [linesIn(doc), linesIn(t.doc)];
      const stays = linesIn(wanted).filter((line) => before.includes(line));
      expect(
        stays.filter((line) => !after.includes(line)),
        is,
      ).toEqual([]);
    }
    say(`${kind}, no backslash: ${tried} tried, ${refused} refused`);
    expect(refused).toBeLessThan(tried);
  }, 120_000);
});

/** What a tutor can do to one line of a list, in the text it has. */
const LINES: Record<string, (line: string, r: Random) => string> = {
  'a line without a box is added': (line) => `${line}\n${/^ */.exec(line)![0]}- fresh1`,
  'a line with a box is added': (line) => `${line}\n${/^ */.exec(line)![0]}- [ ] fresh1`,
  'its box is taken off': (line) => line.replace(/^( *(?:[-*]|\d+[.)]) )\[[ x]\] /, '$1'),
  'it gets a box': (line) => line.replace(/^( *(?:[-*]|\d+[.)]) )(?!\[)/, '$1[x] '),
  'it moves out': (line, r) => line.replace(/^ +/, (space) => ' '.repeat(r.upTo(space.length))),
  'it moves in': (line, r) => ' '.repeat(1 + r.upTo(8)) + line,
};

describe.each(KINDS)('one line of a list in a %s note', (kind, isRich) => {
  /** Each other line with its kind and what it says, and each other box with whether it is ticked. */
  const others = (doc: ProseMirrorNode, named: string) => {
    const isNamed = new RegExp(`${named}(?!\\d)|fresh1`);
    const lines: string[] = [];
    doc.descendants((node, _pos, parent) => {
      const box = parent?.type.name === 'taskItem' && parent.firstChild === node;
      if (node.isTextblock && node.childCount > 0 && !isNamed.test(node.textContent)) {
        const sign = box ? `[${String(parent.attrs.checked)}] ` : '';
        lines.push(`${node.type.name} ${sign}${JSON.stringify(node.content.toJSON())}`);
      }
      return !node.isTextblock;
    });
    return lines.toSorted((x, y) => (x < y ? -1 : 1));
  };

  it.each(Object.entries(LINES))(
    '%s: every other line and box stays',
    (name, does) => {
      let [tried, refused] = [0, 0];
      for (let seed = 1; seed <= TRIES * 4; seed++) {
        const r = random(seed * 15_487_469);
        const doc = docOf(noteAtRandom(r, isRich));
        const was = markdownOf(doc.children);
        const lines = was.split('\n').filter((line) => /^ *(?:[-*]|\d+[.)]) .*word\d+$/.test(line));
        if (lines.length === 0) continue;
        const line = r.pick(lines);
        const written = does(line, r);
        if (written === line) continue;
        tried++;
        const t = write(
          doc,
          was,
          was.replace(line, () => written),
        );
        const is = `${kind}, ${name}, seed ${seed}\n${was}\n=> ${written}\n${t.doc.toString()}`;
        if (t.error) {
          expect(t.isChanged, is).toBe(false);
          refused++;
          continue;
        }
        const named = /word\d+$/.exec(line)![0];
        expect(others(t.doc, named), is).toEqual(others(doc, named));
        const swaps = t.swap ? [t.swap] : [];
        const back = EditorState.create({ doc: t.doc }).tr;
        takeBackChanges(back, swaps, canTakeBack(t.doc, swaps));
        expect(back.doc.eq(doc), is).toBe(true);
      }
      say(`${kind}, ${name}: ${tried} tried, ${refused} refused`);
      expect(refused).toBeLessThan(tried);
    },
    120_000,
  );
});

describe.each(KINDS)('a %s note that the learner writes in as well', (_kind, isRich) => {
  const wordsIn = (doc: ProseMirrorNode) =>
    new Set(doc.textBetween(0, doc.content.size, ' ', ' ').match(/(?:word|typed)\d+(?!\d)/g) ?? []);

  /** The learner does something, and says which words have to be there from then on. */
  function live(
    r: Random,
    doc: ProseMirrorNode,
    must: Set<string>,
    typed: string,
  ): ProseMirrorNode {
    const { tr } = EditorState.create({ doc });
    const positionOf = (block: number) =>
      doc.children.slice(0, block).reduce((at, node) => at + node.nodeSize, 0);
    const does = r.pick(['types', 'types', 'types', 'splits', 'deletes', 'adds'] as const);
    if (does === 'deletes') {
      if (doc.childCount < 2) return doc;
      const i = r.upTo(doc.childCount);
      for (const word of wordsIn(docOf([doc.child(i).toJSON() as Json]))) must.delete(word);
      return tr.delete(positionOf(i), positionOf(i + 1)).doc;
    }
    if (does === 'adds') {
      must.add(typed);
      const line = noteSchema.nodeFromJSON(paragraphOf(typed));
      return tr.insert(positionOf(r.upTo(doc.childCount + 1)), line).doc;
    }
    const spaces: number[] = [];
    doc.descendants((node, pos, parent) => {
      if (!node.isText || parent!.type.spec.code) return;
      for (const { index } of node.text!.matchAll(/ /g)) spaces.push(pos + index);
    });
    if (spaces.length === 0) return doc;
    const at = r.pick(spaces);
    if (does === 'splits') {
      try {
        return tr.split(at).doc;
      } catch {
        return doc;
      }
    }
    must.add(typed);
    return tr.insertText(` ${typed}`, at).doc;
  }

  it('loses none of their words, whatever replies did and were taken back', () => {
    let [changes, refused, left] = [0, 0, 0];
    for (let seed = 1; seed <= TRIES * 10; seed++) {
      const r = random(seed * 104729);
      const json = noteAtRandom(r, isRich);
      let doc = docOf(json);
      const must = wordsIn(doc);
      let [fresh, typed] = [0, 0];
      const freshWord = () => `fresh${++fresh}`;
      let swaps: { swap: NoteSwap; reply: string }[] = [];
      const is = () => `seed ${seed}\n${docOf(json).toString()}\n${doc.toString()}`;

      for (const reply of ['turn_1', 'turn_2', 'turn_3'].slice(0, 1 + r.upTo(3))) {
        for (let k = 0; k < 1 + r.upTo(2); k++) {
          const markdown = markdownOf(doc.children);
          const blocks = doc.children.filter((node) => markdownOf([node]));
          if (blocks.length === 0) continue;
          const i = r.upTo(blocks.length);
          const next = copyOf(doc.toJSON() as Json).content!;
          r.pick(Object.values(DOINGS))(r, next, freshWord);
          const words = markdown.match(/\b(?:word|typed|fresh)\d+\b/g) ?? [''];
          const [replaces, now] = r.pick([
            [r.pick(words), freshWord()],
            [markdownOf([blocks[i]!]), `Instead ${freshWord()}`],
            [markdownOf([blocks[i]!]), ''],
            [markdownOf(blocks.slice(i, i + 2)), r.pick(['', `Both ${freshWord()}`])],
            [markdown, markdownOf(docOf(next).children)],
          ] as const);
          if (!replaces || (replaces === markdown && !now)) continue;
          const t = write(doc, replaces, now, reply);
          if (t.error) {
            expect(t.isChanged, is()).toBe(false);
            refused++;
            continue;
          }
          ({ doc } = t);
          doc.check();
          if (t.swap) swaps.push({ swap: t.swap, reply });
          changes++;
        }
        for (let k = 0; k < r.upTo(4); k++) doc = live(r, doc, must, `typed${++typed}`);
      }

      // Undo, as long as the line above the note offers it.
      const elsewhere: ProseMirrorNode[] = [];
      for (;;) {
        const all = swaps.map(({ swap }) => swap);
        const last = canTakeBack(doc, all).at(-1);
        if (last === undefined) break;
        const { reply } = swaps[last]!;
        const { tr } = EditorState.create({ doc });
        const which = swaps.flatMap((one, i) => (one.reply === reply ? [i] : []));
        if (takeBackChanges(tr, all, which).isLeft) {
          expect(tr.docChanged, is()).toBe(false);
          // Every version from before is kept for them.
          const notes = which.flatMap((i) => all[i]!.note ?? []);
          elsewhere.push(...notes.map((node) => noteSchema.nodeFromJSON(node)));
          left++;
        }
        ({ doc } = tr);
        doc.check();
        swaps = swaps.filter((one) => one.reply !== reply);
      }
      const has = wordsIn(noteSchema.topNodeType.create(null, [...doc.children, ...elsewhere]));
      expect(
        [...must].filter((word) => !has.has(word)),
        is(),
      ).toEqual([]);
    }
    say(`${changes} changes, ${refused} refused, ${left} not undone`);
    expect(refused).toBeLessThan(changes * 0.1);
  }, 120_000);
});
