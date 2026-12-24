import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { JSONContent } from '@tiptap/react';
import type { NoteText } from '../../state/note-saving.ts';
import { storedNoteDoc } from './note-document.ts';
import { noteSchema } from './note-extensions.ts';
import { childrenOf } from './note-merge.ts';
import { sameUnits, type Unit, unitsOf } from './note-units.ts';

interface Word extends Unit {
  isNew: boolean;
}

/**
 * What a note has now and did not have before: its new words, each of them whole, and new pictures,
 * formulas and sketches. Without a before, that is all of it. Load this file when it is needed: it
 * brings the editor of notes with it.
 */
export function wordsSince(before: NoteText | null, now: NoteText): JSONContent[] {
  const blocks = blocksOf(now);
  const units = unitsOf(blocks);
  const isOf = sameUnits(before ? unitsOf(blocksOf(before)) : [], units);
  const words = units.map((unit, i) => ({ ...unit, isNew: isOf[i]! < 0 }));
  return newIn(blocks, 0, words).map((block) => block.toJSON() as JSONContent);
}

function blocksOf({ content, markdown }: NoteText): ProseMirrorNode[] {
  const doc = storedNoteDoc(content, markdown);
  return doc ? childrenOf(noteSchema().nodeFromJSON(doc)) : [];
}

/** What is new of blocks that stand one after the other, the first of them at `at`. */
function newIn(
  blocks: readonly ProseMirrorNode[],
  at: number,
  words: readonly Word[],
): ProseMirrorNode[] {
  let next = 0;
  return blocks.flatMap((block) => {
    const [start, first] = [at, next];
    at += block.nodeSize;
    while (next < words.length && words[next]!.at < at) next++;
    return newOf(block, start, words.slice(first, next));
  });
}

function newOf(block: ProseMirrorNode, start: number, words: readonly Word[]): ProseMirrorNode[] {
  if (!words.some(({ isNew }) => isNew)) return [];
  if (words.every(({ isNew }) => isNew)) return [block];
  if (block.isTextblock) return [block.copy(newWords(block, start + 1, words))];
  const parts = newIn(childrenOf(block), start + 1, words);
  const together = Fragment.from(parts);
  // One cell of a table says nothing in a table.
  const isInTable = block.type.spec.tableRole !== undefined;
  if (!isInTable && block.type.validContent(together)) return [block.copy(together)];
  return parts.flatMap(alone);
}

/** Those that stand next to each other as they are, and a space between the others. */
function newWords(line: ProseMirrorNode, inside: number, words: readonly Word[]): Fragment {
  let found = Fragment.empty;
  /** Where the last new one ended, while no old one came after it. */
  let end: number | null = null;
  for (const { at, size, isNew } of words) {
    if (isNew) {
      if (end === null && found.size > 0) {
        found = found.append(Fragment.from(line.type.schema.text(' ')));
      }
      found = found.append(line.content.cut((end ?? at) - inside, at + size - inside));
    }
    end = isNew ? at + size : null;
  }
  return found;
}

/** Without what it can only be a part of, such as an item without its list. */
const alone = (block: ProseMirrorNode): ProseMirrorNode[] =>
  block.type.isInGroup('block') ? [block] : childrenOf(block).flatMap(alone);
