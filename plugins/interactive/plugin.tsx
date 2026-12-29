import { definePlugin } from 'fairuz';
import { PageLook } from './look';
import { describePage, keepWhatWasSaved, readPage } from './page-data';
import { change, make, read, tryIt } from './page-tools';
import { PageView } from './page-view';

/**
 * What Fairuz makes for the learner to try out: a simulation, a drill, a process to go through
 * step by step. It is a page that the tutor writes, shown in a locked frame. It is never called an
 * app: for the learner it is an activity made for them, not a piece of software.
 */
export default definePlugin({
  items: {
    page: {
      version: 1,
      View: PageView,
      toMarkdown: describePage,
      isEmpty: (data) => readPage(data) === null,
      // Its icon stands beside what it is about.
      next: {
        marginNotes: (data) => {
          const { about } = readPage(data) ?? {};
          return about ? [{ id: 'about', ...about, place: about.passage }] : [];
        },
        Look: PageLook,
      },
      hasCover: true,
      carryOver: keepWhatWasSaved,
    },
  },
  tools: {
    interactive_make: make,
    interactive_change: change,
    interactive_try: tryIt,
    interactive_read: read,
  },
});
