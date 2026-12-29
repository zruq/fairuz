import { definePlugin } from 'fairuz';
import { carryOver } from './carry-over';
import { GlossaryView } from './glossary-view';
import { GlossaryLook } from './look';
import { type Glossary, glossaryMarkdown, termsIn } from './term';
import { readTerms, saveTerms } from './tools';

/**
 * Glossaries: what the words of a text mean in it, each with the passage it comes from. The
 * tutor writes them, and the learner looks things up in them, changes them and recalls them.
 */
export default definePlugin({
  items: {
    glossary: {
      version: 1,
      View: GlossaryView,
      toMarkdown: glossaryMarkdown,
      isEmpty: (glossary: Glossary) => termsIn(glossary).length === 0,
      hasCover: true,
      scrolls: true,
      carryOver,
      next: { Look: GlossaryLook },
    },
  },
  tools: {
    glossary_save: saveTerms,
    glossary_read: readTerms,
  },
});
