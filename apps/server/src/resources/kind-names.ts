import type { ResourceKind } from '@fairuz/contracts';

/** What prompts call a file. The tools count all of them in pages. */
const KIND_NAMES: Record<ResourceKind, string> = {
  pdf: 'PDF',
  images: 'PDF of pictures the learner added (photos or screenshots, one per page)',
  epub: 'e-book (EPUB)',
  markdown: 'Markdown file',
  text: 'text file',
  slides:
    'PDF made from slides, one per page; what the speaker wrote about a slide is in grey below it',
  word: 'PDF made from a Word document',
  web: 'web page, as it was when the learner added it; its address is on the first page',
  table:
    'table (CSV or Excel), a page for some rows each; run_python_sandbox can calculate with all of it',
};

export const kindName = (kind: ResourceKind): string => KIND_NAMES[kind];
