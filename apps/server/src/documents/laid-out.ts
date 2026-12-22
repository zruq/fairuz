import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import {
  type LaidOutFiles,
  PAINTED_FILE,
  type PagePainterReply,
  PagePainterReplySchema,
  type PagePainterRequest,
  type PagePrinterReply,
  PagePrinterReplySchema,
  type PagePrinterRequest,
  type Stretch,
  type TextSettings,
} from '@fairuz/contracts';
import { removeLeftover } from '../managed-files.ts';
import type { PdfiumService } from '../pdf/pdfium-service.ts';
import { type ParentChannel, shellChannel } from '../shell-channel.ts';
import { assetsOf, hasFormula, type Look } from '../texts/looks.ts';
import { textFonts } from '../texts/text-fonts.ts';
import { userError } from '../user-error.ts';
import { withoutWindowHeights } from './reading-text.ts';
import { type Asset, MATH_FONT_PATH } from './source-document.ts';
import { printableNotes, RULER, type SpeakerNotes } from './speaker-notes.ts';

type Files = Pick<LaidOutFiles, 'folder' | 'files'>;

/** Lays out sources on pages and leaves `0.pdf`, `1.pdf`… in the job's folder. Throws when it can't. */
export type PagePrinter = (job: Files & Pick<PagePrinterRequest, 'sources'>) => Promise<void>;
/** Draws something, or says what cannot be seen of each source. Throws when it can't. */
export type PagePainter = (
  job: Files & Pick<PagePainterRequest, 'work'>,
) => Promise<PagePainterReply['unseen']>;

/** What the desktop shell lays out. Undefined when the server runs on its own: only Electron can. */
export interface Shell {
  printer?: PagePrinter;
  painter?: PagePainter;
}

export function desktopShell(
  parent: ParentChannel<PagePrinterRequest | PagePainterRequest> = process,
): Shell {
  const print = shellChannel<PagePrinterRequest, PagePrinterReply>(parent, PagePrinterReplySchema);
  const paint = shellChannel<PagePainterRequest, PagePainterReply>(parent, PagePainterReplySchema);
  if (!print || !paint) return {};
  const answered = <T extends { error: string | null }>(reply: T | null): T => {
    if (!reply) throw new Error('The desktop app closed meanwhile');
    if (reply.error !== null) throw new Error(reply.error);
    return reply;
  };
  return {
    printer: async (job) => {
      answered(await print((id) => ({ kind: 'page_printer.request', id, ...job })));
    },
    painter: async (job) =>
      answered(await paint((id) => ({ kind: 'page_painter.request', id, ...job }))).unseen,
  };
}

const RULER_HTML = `<a href="${RULER.address}" id="${RULER.top}" style="all:initial;position:absolute;top:0;left:0;width:72pt;height:72pt"></a><a id="${RULER.end}" style="all:initial;position:absolute;top:72pt;left:0"></a>`;

/** Links nobody sees: Chromium notes the place of an `id` only when something links to it. */
function withPlaces(html: string, ids: readonly string[]): string {
  const links = [RULER.top, RULER.end, ...ids].map((id) => `<a href="#${id}"></a>`).join('');
  const end = html.lastIndexOf('</body>');
  return `${html.slice(0, end)}${RULER_HTML}<div style="display:none!important">${links}</div>${html.slice(end)}`;
}

/** What has to be laid out by the desktop app: each time in a folder of its own, gone afterwards. */
export class LaidOut {
  private readonly dir: string;
  private readonly pdfium: PdfiumService;
  private readonly shell: Shell;

  constructor(dir: string, pdfium: PdfiumService, shell: Shell) {
    this.dir = dir;
    this.pdfium = pdfium;
    this.shell = shell;
  }

  /** The PDF of some slides with the speaker's notes under each. */
  async putUnderSlides(slides: Uint8Array, notes: SpeakerNotes): Promise<Buffer> {
    const failed = (reason: unknown) => userError('pages_not_made', {}, String(reason));
    const { printer } = this.shell;
    if (!printer) throw failed('No desktop app to print with');
    const { html, places } = printableNotes(notes);
    try {
      return await this.inFolder(async (folder, add) => {
        await add('notes.html', 'text/html; charset=utf-8', withPlaces(html, places));
        await printer({ ...folder, sources: ['notes.html'] });
        const printed = await readFile(join(folder.folder, '0.pdf'));
        return this.pdfium.putNotesUnderSlides(slides, printed, notes);
      });
    } catch (err) {
      throw failed(err);
    }
  }

  /** A PNG of a page, a passage or a picture. */
  async paint(look: Look, assets: ReadonlyMap<string, Asset>): Promise<Buffer> {
    const { painter } = this.shell;
    if (!painter) throw new Error('No desktop app to draw it');
    return this.inFolder(async (folder, add) => {
      for (const [path, { bytes, type }] of assetsOf(look, assets)) {
        // The window gets the styles of the file like this, and lays the chapter out by them.
        const isSheet = look.font !== undefined && type.startsWith('text/css');
        const css = isSheet && withoutWindowHeights(Buffer.from(bytes).toString('utf8'));
        await add(path, type, css || bytes);
      }
      if (hasFormula(look.html)) await this.addMathFont(folder);
      if (look.font) await this.addTextFonts(folder, look.font);
      await add(look.path, 'text/html; charset=utf-8', look.html);
      await painter({ ...folder, work: { kind: 'paint', source: look.path, ...look.work } });
      return readFile(join(folder.folder, PAINTED_FILE));
    });
  }

  /**
   * What of each part nobody can see. When that cannot be found out, nothing is left out: the text
   * of a PDF is taken as it is as well, and all of it goes to the tutor as what a stranger wrote.
   */
  async unseenIn(looks: readonly Look[], assets: ReadonlyMap<string, Asset>): Promise<Stretch[][]> {
    const { painter } = this.shell;
    if (!painter) return [];
    try {
      return await this.inFolder(async (folder, add) => {
        const added = new Set<string>();
        for (const look of looks) {
          for (const [path, { bytes, type }] of assetsOf(look, assets)) {
            // Pictures say nothing about the text.
            if (added.has(path) || type.startsWith('image/')) continue;
            added.add(path);
            await add(path, type, bytes);
          }
          await add(look.path, 'text/html; charset=utf-8', look.html);
        }
        const sources = looks.map(({ path }) => path);
        const unseen = await painter({ ...folder, work: { kind: 'look', sources } });
        return unseen.map((stretches) => stretches ?? []);
      });
    } catch (err) {
      console.warn('[fairuz] could not look for hidden text:', err);
      return [];
    }
  }

  /** Files that a crash left behind. */
  removeAbandoned(): void {
    try {
      rmSync(this.dir, { recursive: true, force: true });
    } catch (err) {
      // LibreOffice can still run after a crash, and Fairuz starts all the same.
      console.warn('[fairuz] could not remove what was left of a file:', err);
    }
  }

  private async inFolder<T>(
    use: (
      job: Files,
      add: (path: string, type: string, bytes: Uint8Array | string) => Promise<void>,
    ) => Promise<T>,
  ): Promise<T> {
    const folder = join(this.dir, randomUUID());
    const files: Files['files'] = {};
    let count = 0;
    try {
      await mkdir(folder, { recursive: true });
      return await use({ folder, files }, async (path, type, bytes) => {
        const name = `f${count++}`;
        files[path] = { name, type };
        await writeFile(join(folder, name), bytes);
      });
    } finally {
      await removeLeftover(folder);
    }
  }

  private async addTextFonts({ folder, files }: Files, font: TextSettings['font']): Promise<void> {
    let count = 0;
    for (const [path, file] of textFonts(font).files) {
      const name = `font${count++}`;
      await copyFile(file, join(folder, name));
      files[path] = { name, type: 'font/woff2' };
    }
  }

  private async addMathFont({ folder, files }: Files): Promise<void> {
    await copyFile(MATH_FONT_FILE, join(folder, 'math'));
    files[MATH_FONT_PATH] = { name: 'math', type: 'font/woff2' };
  }
}

export const MATH_FONT_FILE = createRequire(import.meta.url).resolve(
  '@fontsource/stix-two-math/files/stix-two-math-latin-400-normal.woff2',
);
