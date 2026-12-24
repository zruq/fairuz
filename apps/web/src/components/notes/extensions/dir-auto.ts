import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Extension } from '@tiptap/react';

/** Pictures alone, or the sign of a menu: `dir="auto"` takes them for left to right. */
const NO_WORDS_YET = /^\s*(?:[/@][^\p{L}]*)?$/u;

/**
 * Adds `dir="auto"` to prose block nodes so multilingual / RTL notes align naturally per
 * paragraph, while code blocks, math, and Mermaid stay isolated as `dir="ltr"`.
 */
export const DirAuto = Extension.create({
  name: 'dirAuto',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading', 'blockquote', 'listItem', 'taskItem', 'callout'],
        attributes: {
          dir: {
            default: 'auto',
            renderHTML: () => ({ dir: 'auto' }),
            parseHTML: () => 'auto',
          },
        },
      },
    ];
  },
  /** Keeps the line being written on the side of the interface until it has words. */
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          decorations({ doc, selection: { $from } }) {
            const { parent } = $from;
            if (parent.type.spec.code || !parent.isTextblock) return null;
            let written = '';
            // Attachments and mentions have names, which are not what the learner writes.
            parent.forEach((node) => (written += node.text ?? ''));
            if (!NO_WORDS_YET.test(written)) return null;
            return DecorationSet.create(doc, [
              Decoration.node($from.before(), $from.after(), { style: 'direction: inherit' }),
            ]);
          },
        },
      }),
    ];
  },
});
