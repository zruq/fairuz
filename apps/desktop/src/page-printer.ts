import type { ChildProcess } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type PagePrinterRequest, PagePrinterRequestSchema } from '@fairuz/contracts';
import { withBookWindow } from './book-window.ts';
import { serveLayoutJobs } from './layout-jobs.ts';

const printPages = ({ sources, ...book }: PagePrinterRequest): Promise<void> =>
  withBookWindow(book, {}, async ({ at }) => {
    for (const [index, source] of sources.entries()) {
      const pdf = await at(source, (contents) =>
        contents.printToPDF({
          preferCSSPageSize: true,
          printBackground: true,
          generateTaggedPDF: false,
          generateDocumentOutline: false,
        }),
      );
      await writeFile(join(book.folder, `${index}.pdf`), pdf);
    }
  });

/** Prints for the local server. */
export const servePagePrinter = (server: ChildProcess): void =>
  serveLayoutJobs<PagePrinterRequest, object>(server, {
    request: 'page_printer.request',
    reply: 'page_printer.reply',
    schema: PagePrinterRequestSchema,
    run: async (request) => {
      await printPages(request);
      return {};
    },
  });
