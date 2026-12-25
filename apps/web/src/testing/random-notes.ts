import { serializeProseMirrorToMarkdown } from '@fairuz/contracts';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { getSchema, type JSONContent } from '@tiptap/react';
import { NOTE_CONTENT_EXTENSIONS } from '../components/notes/note-extensions.ts';

/** Notes made at random, with all that a note can have in it, and what a tutor can do to them. */

export type Json = JSONContent;
export const noteSchema = getSchema(NOTE_CONTENT_EXTENSIONS);
export const docOf = (content: readonly Json[]) =>
  ProseMirrorNode.fromJSON(noteSchema, { type: 'doc', content });
export const markdownOf = (blocks: readonly ProseMirrorNode[]) =>
  serializeProseMirrorToMarkdown({ type: 'doc', content: blocks.map((node) => node.toJSON()) });
export const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function random(seed: number) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const upTo = (n: number) => Math.floor(next() * n);
  return {
    upTo,
    isOneIn: (n: number) => upTo(n) === 0,
    pick: <T>(from: readonly T[]): T => from[upTo(from.length)]!,
    times: <T>(least: number, most: number, make: () => T): T[] =>
      Array.from({ length: least + upTo(most - least + 1) }, make),
  };
}
export type Random = ReturnType<typeof random>;

const WORDS =
  'alpha beta gamma المصفوفة قطر 行列 x_1 a*b 3. e.g. f(x) <T> C# #tag 100% $5 ~ok a=b [1] it’s - + > &amp; über I. q|r \\n'.split(
    ' ',
  );
const MARKS: Json[] = [
  ...['bold', 'italic', 'strike', 'highlight', 'code', 'underline'].map((type) => ({ type })),
  { type: 'link', attrs: { href: 'https://example.com/a_b' } },
];
const text = (words: string, marks: Json[] = []): Json => ({
  type: 'text',
  text: words,
  ...(marks.length > 0 ? { marks: marks as { type: string }[] } : {}),
});
export const paragraphOf = (words: string): Json => ({ type: 'paragraph', content: [text(words)] });

/** Each line of text has a word that is nowhere else in the note. */
export function noteAtRandom(r: Random, isRich: boolean): Json[] {
  let named = 0;
  const marksAtRandom = (): Json[] => {
    if (!isRich || !r.isOneIn(3)) return [];
    const one = r.pick(MARKS);
    const other = r.pick(MARKS);
    // The editor has no code with another mark.
    const isTwo =
      r.isOneIn(4) && one !== other && ![one, other].some(({ type }) => type === 'code');
    return isTwo ? [one, other] : [one];
  };
  const line = (): Json[] => {
    const parts = r.times(1, 4, (): Json[] => {
      const words = r.times(1, 3, () => r.pick(WORDS)).join(' ');
      const more: Json[] = r.isOneIn(7)
        ? [{ type: 'inlineMath', attrs: { latex: r.pick(['x^2', '\\alpha_1', 'a*b', 'a < b']) } }]
        : isRich && r.isOneIn(10)
          ? [{ type: 'pdfCitation', attrs: { resourceId: 'res_1', pageNum: 1 + r.upTo(9) } }]
          : isRich && r.isOneIn(12)
            ? [{ type: 'hardBreak' }]
            : [];
      // A mark can end in the middle of a word.
      return [text(words, marksAtRandom()), text(isRich && r.isOneIn(8) ? 's ' : ' '), ...more];
    });
    return [...parts.flat(), text(`word${++named}`)];
  };
  const paragraph = (): Json => ({ type: 'paragraph', content: line() });
  const thing = (): Json =>
    r.pick<Json>([
      { type: 'blockMath', attrs: { latex: 'y=1' } },
      { type: 'codeBlock', attrs: { language: 'py' }, content: [text('a\n\n  b')] },
      {
        type: 'noteImage',
        attrs: {
          drawingId: `drw_${++named}`,
          alt: 'a.png',
          caption: r.pick(['', 'Mine']),
          pageNum: r.pick([null, 5]),
          resourceId: r.pick([null, 'res_2']),
        },
      },
      {
        type: 'pluginItem',
        attrs: {
          pluginId: 'whiteboards',
          kind: 'whiteboard',
          itemId: `pi_${++named}`,
          title: 'Sketch',
          height: 700,
        },
      },
    ]);
  const list = (depth: number): Json => {
    const type = r.pick(['bulletList', 'orderedList', 'taskList']);
    return {
      type,
      content: r.times(1, 4, () => ({
        type: type === 'taskList' ? 'taskItem' : 'listItem',
        ...(type === 'taskList' ? { attrs: { checked: r.isOneIn(2) } } : {}),
        content: [
          paragraph(),
          ...(depth < 2 && r.isOneIn(5) ? [list(depth + 1)] : []),
          ...(isRich && r.isOneIn(6) ? [r.pick([thing, paragraph])()] : []),
        ],
      })),
    };
  };
  const row = (type: string): Json => ({
    type: 'tableRow',
    content: [0, 1].map(() => ({
      type,
      content: [paragraph(), ...(isRich && r.isOneIn(6) ? [r.pick([thing, () => list(2)])()] : [])],
    })),
  });
  const block = (): Json => {
    const kind = r.upTo(20);
    if (kind < 8) return r.isOneIn(8) ? { type: 'paragraph' } : paragraph();
    if (kind < 10) return { type: 'heading', attrs: { level: 1 + r.upTo(3) }, content: line() };
    if (kind < 14) return list(0);
    if (kind < 15) return { type: 'blockquote', content: r.times(1, 2, paragraph) };
    if (kind < 16) {
      const tone = r.pick(['note', 'tip', 'warning']);
      return { type: 'callout', attrs: { tone }, content: r.times(1, 2, paragraph) };
    }
    if (kind < 17) return { type: 'horizontalRule' };
    if (kind < 19) return thing();
    return { type: 'table', content: [row('tableHeader'), row('tableCell'), row('tableCell')] };
  };
  return r.times(2, 8, block);
}

const says = (block: Json | undefined) =>
  block !== undefined && markdownOf([ProseMirrorNode.fromJSON(noteSchema, block)]) !== '';

/** Changes a note in place. False when there is nothing in it to do that to. */
type Doing = (r: Random, note: Json[], fresh: () => string) => boolean;

function inList(
  isIt: (list: Json) => boolean,
  does: (r: Random, items: Json[], list: Json, fresh: () => string) => void,
): Doing {
  return (r, note, fresh) => {
    const lists = note.filter((block) => block.type!.endsWith('List') && isIt(block));
    if (lists.length === 0) return false;
    const list = r.pick(lists);
    does(r, list.content!, list, fresh);
    return true;
  };
}
const hasTwo = ({ content }: Json) => content!.length > 1;
/** Two blocks side by side that both say something. */
function inTwo(does: (note: Json[], i: number, fresh: () => string) => void, least = 3): Doing {
  return (r, note, fresh) => {
    const i = r.upTo(note.length - 1);
    if (note.length < least || !says(note[i]) || !says(note[i + 1])) return false;
    does(note, i, fresh);
    return true;
  };
}

export const DOINGS: Record<string, Doing> = {
  'two blocks trade places': inTwo((note, i) => {
    [note[i], note[i + 1]] = [note[i + 1]!, note[i]!];
  }, 2),
  'a block moves to the end': (r, note) => {
    const i = r.upTo(note.length - 1);
    if (note.length < 3 || !says(note[i])) return false;
    note.push(...note.splice(i, 1));
    return true;
  },
  'a block is taken out': (r, note) => {
    const i = r.upTo(note.length);
    if (note.length < 2 || !says(note[i])) return false;
    note.splice(i, 1);
    return true;
  },
  'two blocks are taken out': inTwo((note, i) => void note.splice(i, 2)),
  'the first two are taken out': (_r, note) => {
    if (note.length < 3 || !says(note[0]) || !says(note[1])) return false;
    note.splice(0, 2);
    return true;
  },
  'a block is put in': (r, note, fresh) => {
    note.splice(r.upTo(note.length + 1), 0, paragraphOf(`New ${fresh()}`));
    return true;
  },
  'one block for two': inTwo((note, i, fresh) => {
    note.splice(i, 2, paragraphOf(`Short ${fresh()}`));
  }),
  'an item more': inList(
    () => true,
    (r, items, { type }, fresh) => {
      const isTask = type === 'taskList';
      items.splice(r.upTo(items.length + 1), 0, {
        type: isTask ? 'taskItem' : 'listItem',
        ...(isTask ? { attrs: { checked: false } } : {}),
        content: [paragraphOf(`item ${fresh()}`)],
      });
    },
  ),
  'an item less': inList(hasTwo, (r, items) => void items.splice(r.upTo(items.length), 1)),
  'two items trade places': inList(hasTwo, (r, items) => {
    const i = r.upTo(items.length - 1);
    [items[i], items[i + 1]] = [items[i + 1]!, items[i]!];
  }),
  'an item moves in under the one before it': inList(hasTwo, (r, items, { type }) => {
    const i = 1 + r.upTo(items.length - 1);
    const [one] = items.splice(i, 1);
    const above = items[i - 1]!.content!;
    if (above.at(-1)!.type === type) above.at(-1)!.content!.push(one!);
    else above.push({ type, content: [one!] });
  }),
  'an item moves out of the one it is under': (r, note) => {
    const isIn = ({ content }: Json, type: string) => content!.at(-1)!.type === type;
    const lists = note.filter(
      ({ type, content }) => type!.endsWith('List') && content!.some((one) => isIn(one, type!)),
    );
    if (lists.length === 0) return false;
    const { type, content: items } = r.pick(lists);
    const i = items!.findIndex((one) => isIn(one, type!));
    const above = items![i]!.content!;
    items!.splice(i + 1, 0, above.at(-1)!.content!.pop()!);
    if (above.at(-1)!.content!.length === 0) above.pop();
    return true;
  },
  'a box is ticked': inList(
    ({ type }) => type === 'taskList',
    (r, items) => {
      const one = r.pick(items);
      one.attrs = { checked: !one.attrs!.checked };
    },
  ),
  'a heading of another level': (r, note) => {
    const headings = note.filter(({ type }) => type === 'heading');
    if (headings.length === 0) return false;
    const one = r.pick(headings);
    one.attrs = { level: ((one.attrs!.level as number) % 3) + 1 };
    return true;
  },
  'a word is made bold': (r, note) => {
    const isNamed = ({ text: words }: Json) => (words ?? '').startsWith('word');
    const lines = note.filter(
      ({ type, content }) => type === 'paragraph' && content?.some(isNamed),
    );
    if (lines.length === 0) return false;
    r.pick(lines).content!.find(isNamed)!.marks = [{ type: 'bold' }];
    return true;
  },
  'other words in two places': (r, note, fresh) => {
    let json = JSON.stringify(note);
    const words = json.match(/word\d+/g) ?? [];
    if (words.length < 2) return false;
    for (const word of [r.pick(words), r.pick(words)])
      json = json.replace(`"${word}"`, `"${fresh()}"`);
    note.splice(0, note.length, ...(JSON.parse(json) as Json[]));
    return true;
  },
  'a paragraph becomes a heading': (r, note) => {
    const lines = note.filter((block) => block.type === 'paragraph' && says(block));
    // A heading has no lines of its own.
    const plain = lines.filter(({ content }) => !content!.some(({ type }) => type === 'hardBreak'));
    if (plain.length === 0) return false;
    Object.assign(r.pick(plain), { type: 'heading', attrs: { level: 2 } });
    return true;
  },
};
