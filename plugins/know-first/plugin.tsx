import { definePlugin } from 'fairuz';
import { carriedOver } from './carry-over';
import { type List, listIn } from './list';
import { ListView } from './list-view';
import { ListLook } from './look';
import { marginNotesOf } from './margin-notes';
import { listMarkdown } from './markdown';
import { NoteView } from './note-view';
import { readList, saveList } from './tools';

/**
 * What to know first: what a book or a course takes for granted, by the chapter that
 * needs it. The tutor writes it, and the learner says what they know already.
 */
export default definePlugin({
  items: {
    list: {
      version: 1,
      View: ListView,
      toMarkdown: listMarkdown,
      isEmpty: (data: List) => listIn(data) === null,
      hasCover: true,
      scrolls: true,
      carryOver: (now: List, from: List | null, to: List | null) =>
        carriedOver(listIn(now), listIn(from), listIn(to)),
      next: { marginNotes: marginNotesOf, NoteView, Look: ListLook },
    },
  },
  tools: {
    know_first_save: saveList,
    know_first_read: readList,
  },
});
