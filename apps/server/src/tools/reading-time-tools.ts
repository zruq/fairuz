import {
  type GetReadingTimeToolInput,
  printedPageOf,
  type Resource,
  type ToolJsonDefinition,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';

/** How long the learner had which page open, for the tutor. */

const MAX_PAGES = 200;

/** With every result: a number on its own reads like proof. */
const WHAT_IT_SAYS =
  'How long pages were open while the learner was at the computer, not how long they read them. It also counts while they write to you beside the page, and pages that you or Fairuz opened for them. It leaves out visits of a few seconds, long stretches without touching anything, and a second file beside the one in use, and knows nothing of what they read on paper, elsewhere or before. Hours on a page can be care, trouble or a break. Take it as a hint next to what they say, never tell them what they have or have not read, and do not list it to them unless they ask.';

export const READING_TIME_TOOLS: ToolJsonDefinition[] = [
  {
    name: 'get_reading_time',
    description:
      'Return which pages the learner had open, for how long, on how many days and when last: a total for each file, or with resourceId page by page (a long list comes in pieces: go on with `fromPage` from `next`). Look here when how far they are with a text decides what helps them and they have not said, such as before you explain a section they may be new to, and when they ask about their reading. Open is not read: it is a hint, so when it matters and stays unclear, ask.',
    jsonSchema: {
      type: 'object',
      properties: {
        resourceId: { type: 'string', description: 'Page by page in this file' },
        fromPage: { type: 'number', description: 'First PDF page, with resourceId' },
        toPage: { type: 'number', description: 'Last PDF page, with resourceId' },
      },
    },
  },
];

export function readingTimeByFile(db: FairuzDatabase, projectId: string) {
  return {
    note: WHAT_IT_SAYS,
    files: db.listResources(projectId).map(({ id, title, pageCount }) => {
      const pages = db.readingTime(id);
      const lastOpened = pages.map((page) => page.lastOpened).toSorted();
      return {
        resourceId: id,
        title,
        pageCount,
        pagesOpened: pages.length,
        ...(pages.length > 0
          ? {
              openSeconds: pages.reduce((sum, { seconds }) => sum + seconds, 0),
              lastOpened: lastOpened.at(-1),
            }
          : {}),
      };
    }),
  };
}

/** The pages of one file, in its order. */
export function readingTimeByPage(
  db: FairuzDatabase,
  { id, title }: Resource,
  { fromPage = 1, toPage = Infinity }: GetReadingTimeToolInput,
) {
  const opened = db
    .readingTime(id)
    .filter(({ pageNum }) => pageNum >= fromPage && pageNum <= toPage);
  const labels = db.getPageLabels(id);
  const next = opened[MAX_PAGES]?.pageNum;
  return {
    note: WHAT_IT_SAYS,
    resourceId: id,
    title,
    ...(next ? { next } : {}),
    pages: opened.slice(0, MAX_PAGES).map(({ pageNum, seconds, days, lastOpened }) => {
      const printedPage = printedPageOf(labels, pageNum);
      return {
        page: pageNum,
        ...(printedPage ? { printedPage } : {}),
        openSeconds: seconds,
        days,
        lastOpened,
      };
    }),
  };
}
