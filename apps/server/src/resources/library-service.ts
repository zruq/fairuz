import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path';
import type {
  ActiveViewContext,
  CreateCropInput,
  Crop,
  Drawing,
  ImageMimeType,
  ImportImagesInput,
  ImportResourceInput,
  ImportWebPageInput,
  NormalizedBBox,
  PdfManifest,
  Placed,
  PdfManifestFallbackPage,
  PageText,
  Resource,
  ResourceKind,
  SaveDrawingInput,
  Spot,
  Stretch,
  Thread,
  TutorMarkInput,
  TextPlace,
  InkChange,
  InkStroke,
  DrawnPaper,
  TutorDrawing,
  SameResourcesResult,
  UnitLine,
} from '@fairuz/contracts';
import { hasOwnText, isInkOver, pictureBox, threadTitleFromText } from '@fairuz/contracts';
import type { FairuzDatabase, UnusedFiles } from '../db.ts';
import { readEpub } from '../documents/epub.ts';
import { LaidOut, type Shell } from '../documents/laid-out.ts';
import { readingParts } from '../documents/reading-text.ts';
import { SAVED_PAGE_ENDING, savePage } from '../documents/saved-page.ts';
import type { SourceDocument } from '../documents/source-document.ts';
import { openOnWeb, plainAddress, type WebPageOpener } from '../documents/web-pages.ts';
import { readMarkdown, readPlainText } from '../documents/written-text.ts';
import type { InkPages } from '../ink-store.ts';
import {
  ensureFileContent,
  pngSize,
  readCachedPng,
  removeWithRetry,
  sha256Of,
  writeFileAtomic,
} from '../managed-files.ts';
import {
  type FairuzStoragePaths,
  projectWorkspaceDir,
  resolveProjectWorkspaceDir,
} from '../paths.ts';
import { union } from '../pdf/passage-match.ts';
import {
  computeCropRenderCacheKey,
  computeDeterministicCropId,
  type PdfiumService,
} from '../pdf/pdfium-service.ts';
import type { DrawnOver } from '../pdf/draw-ink.ts';
import { pngToJpeg } from '../pdf/png-encoder.ts';
import { pixelsOf, printedOn } from '../pdf/printed-map.ts';
import { linesOnPapers, linesOver } from '../tutor-drawings/lines.ts';
import { OfficeConverter } from '../office/convert.ts';
import { OfficeApp } from '../office/office-app.ts';
import { OfficePages } from '../office/office-pages.ts';
import type { CommentOutcome, CommentToWrite } from '../tools/comment-tools.ts';
import { type MarkOutcome, type MarkProblem, whatIsWrong } from '../tools/mark-tools.ts';
import { userError } from '../user-error.ts';
import { cameFrom } from './came-from.ts';
import type { PictureReader } from '../page-reader/page-reader.ts';
import { PictureTexts, seenIn } from './picture-texts.ts';
import { GivenFiles } from './given-files.ts';
import { inspectText } from '../texts/inspect-text.ts';
import {
  hasInk,
  type InkOn,
  inkOnPart,
  isOnWholePage,
  LONGEST_LOOK,
  type Look,
  lookOfPage,
  lookOfPlace,
  looksOfParts,
  NO_INK,
} from '../texts/looks.ts';
import {
  cutText,
  packText,
  SAVED_TEXT_ENDING,
  type SavedSheet,
  textOf,
} from '../texts/saved-text.ts';
import { TextFile } from '../texts/text-file.ts';
import { readTable } from '../tables/read-table.ts';
import { type OpenText, TextFiles } from './text-files.ts';
import { UploadStore } from './upload-store.ts';

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Pages whose text an import reads before it is done; the rest follow in the background. */
const PAGES_READ_AT_IMPORT = 500;
const IMPORT_READING_MS = 5_000;
/** The PDF engine has 2 GB, and making the document takes the photos several times over. */
const MAX_IMAGES_MB = 400;
/** Pages read or indexed at a time in the background: a fraction of a second. */
const PAGES_PER_STEP = 25;
const STEP_READING_MS = 150;
const PAUSE_BETWEEN_STEPS_MS = 15;
const pause = () => new Promise((resolve) => setTimeout(resolve, PAUSE_BETWEEN_STEPS_MS));

/** Text and scans stay below this as PNG at the resolution the tutor reads pages in. */
const MAX_PAGE_PNG_BYTES = 500 * 1024;
/** Small print stays as readable as in the PNG, at about a tenth of its size. */
const PAGE_JPEG_QUALITY = 82;

/** For the tutor to look at what it drew, on its longer side. */
const LOOK_PIXELS = 1000;
/** Of a page of a text, to see what is printed on it and what the tutor draws. */
const PAPER_DPI = 144;

/** Where a chapter's title usually is. */
const HEAD_OF_PAGE = { x: 0.12, y: 0.04, width: 0.76, height: 0.06 };

/** For the pictures of what the tutor marked, once they are needed: as in `CreateCropInputSchema`. */
const CAPTURE_DPI = 216;

/** A table of a file, and the pages with its rows. */
export interface SheetOnPages extends SavedSheet {
  pages: { first: number; last: number };
}

export type PlaceToMark =
  | {
      spot: Placed;
      text: string;
      continues: boolean;
      /** On a page of a PDF: the characters before it, where it was found by its words. */
      at: number | null;
    }
  | Exclude<MarkOutcome, { crop: Crop }>;

const MAX_DRAWING_BYTES = 10 * 1024 * 1024;
const MIME_TO_EXT: Record<ImageMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/** What a place in a text was drawn by, in names of pictures: another way to draw needs a new one. */
const LOOKS_VERSION = 'text-1';
/** Goes up when the line of a stroke is worked out in another way (`ink-line.ts`). */
const INK_LINE_VERSION = 'ink-1';

/** Files with a text of their own, by the ending of their name. */
const TEXT_KINDS: Record<string, { kind: ResourceKind; read: (bytes: Buffer) => SourceDocument }> =
  {
    '.epub': { kind: 'epub', read: readEpub },
    '.md': { kind: 'markdown', read: readMarkdown },
    '.markdown': { kind: 'markdown', read: readMarkdown },
    '.txt': { kind: 'text', read: readPlainText },
  };

/** Files that LibreOffice turns into pages. */
const OFFICE_KINDS: Record<string, 'slides' | 'word'> = {
  '.pptx': 'slides',
  '.ppsx': 'slides',
  '.pptm': 'slides',
  '.ppt': 'slides',
  '.pps': 'slides',
  '.odp': 'slides',
  '.docx': 'word',
  '.docm': 'word',
  '.doc': 'word',
  '.odt': 'word',
  '.rtf': 'word',
};

/** Files with tables. Those Fairuz can't read itself are made into a workbook by LibreOffice first. */
const TABLES = new Set(['.csv', '.tsv', '.xlsx', '.xlsm']);
const OFFICE_TABLES = new Set(['.xls', '.ods']);

/** What the name of a file ends with when Fairuz can add it. */
const ENDINGS = new Set([
  '.pdf',
  ...Object.keys(TEXT_KINDS),
  ...Object.keys(OFFICE_KINDS),
  ...TABLES,
  ...OFFICE_TABLES,
]);

/** For a file from the web whose name says nothing. */
const ENDINGS_BY_TYPE: Record<string, string> = {
  'application/pdf': '.pdf',
  'application/epub+zip': '.epub',
  'text/markdown': '.md',
  'text/plain': '.txt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.oasis.opendocument.presentation': '.odp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/msword': '.doc',
  'application/vnd.oasis.opendocument.text': '.odt',
  'application/rtf': '.rtf',
  'text/csv': '.csv',
  'text/tab-separated-values': '.tsv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.oasis.opendocument.spreadsheet': '.ods',
};

/** What LibreOffice calls a slide without a title. */
const UNTITLED_SLIDE = /^Slide \d+$/;

/** A file to add: `sourcePath` is where one on the learner's disk is, `uploadId` one that was sent. */
type FileToAdd = Omit<ImportResourceInput, 'fileId'> & { sourcePath?: string };

interface NewFile {
  projectId: string;
  title: string;
  /** The learner wrote it. */
  titleIsOwn?: boolean;
  /** Its folders and name, for a file that was on the learner's computer. */
  cameFrom?: string | null;
  webAddress?: string;
}

interface NewPdf extends NewFile {
  kind: ResourceKind;
  bytes: Buffer;
  /** The file it was made from, for slides and Word files, to keep beside it. */
  original?: { bytes: Buffer; ending: string };
}

interface NewText extends NewFile {
  kind: ResourceKind;
  /** The file itself. */
  bytes: Buffer;
  ending: string;
  document: SourceDocument;
}

function defaultTitle(fileName: string): string {
  const ending = extname(fileName);
  return (ENDINGS.has(ending.toLowerCase()) && basename(fileName, ending)) || fileName;
}

/** How the names of the pictures of a PDF's pages start. */
/**
 * The words of a passage. Not as the window has them: that knows nothing of what cannot be seen. But
 * what the learner has selected by itself, they have seen, whatever was made out of it before.
 */
const wordsOf = (file: TextFile, place: TextPlace, selected = ''): string =>
  file.wordsAt(place) || selected.trim();

const pagePicturesOf = (sha256: string) => `manifest_${sha256.slice(0, 24)}_p`;

/** The same with ink on them. The ink is of one project, so these go by the file in it. */
const INKED_PAGES = 'ink_';
/** The same of a passage or an area. */
const INKED_PASSAGE = 'inked_';
/** All names that pictures of passages can have. */
const PASSAGE_PICTURE = /^(?:render|text|inked)_[0-9a-f]{24}\.png$/;
const PAGE_PICTURE = /^(manifest_[0-9a-f]{24}_p)\d+_\d+\.(?:png|jpg)$/;
/** One that was being written when the app was cut off (`writeFileAtomic`). */
const UNFINISHED_PICTURE = /^\w+\.(?:png|jpg)\.[0-9a-f]{12}\.partial$/;
/** What Fairuz puts in the workspace of a CLI. What is in `scratch` is the CLI's. */
const COPIES = ['crops', 'drawings', 'CONTEXT.md'];
const inkedPagesOf = (resourceId: string) => `${INKED_PAGES}${resourceId}_p`;

/** Changes with anything that can be seen of the ink. */
const inkKey = (about: readonly string[], ink: InkOn): string => {
  const { strokes, layout, drawings, tutor } = ink;
  const looks = strokes.map(({ kind, color, size, felt, points, on }) => [
    kind,
    color,
    size,
    felt,
    points,
    ...(on ? [on] : []),
  ]);
  const all = [
    INK_LINE_VERSION,
    about,
    looks,
    ...(layout ? [layout, drawings.map(({ near }) => near)] : []),
    ...(tutor.length > 0 ? [{ tutor }] : []),
  ];
  return sha256Hex(Buffer.from(JSON.stringify(all))).slice(0, 24);
};

/** What lies over a page of a PDF. */
const overPage = ({ strokes, tutor }: InkOn): DrawnOver => ({
  strokes,
  lines: tutor.flatMap(({ lines }) => lines),
});

/** What the tutor drew on the pictures of a passage, or on the page that a text lays out itself. */
function tutorOver(
  drawings: readonly TutorDrawing[],
  place: TextPlace,
  file: TextFile,
): InkOn['tutor'] {
  const [first, last] = file.extentOfPlace(place).pictures;
  const isIn = ({ picture }: DrawnPaper) =>
    !picture || (picture.part === place.part && picture.picture >= first && picture.picture < last);
  return linesOnPapers(
    drawings.map((drawing) => ({ ...drawing, papers: drawing.papers.filter(isIn) })),
  );
}

/** Of a sheet of paper. How high a page is matters here only for half the thickness of a line. */
const USUAL_ASPECT = Math.SQRT2;

function isInside(dir: string, path: string): boolean {
  const rel = relative(resolve(dir), resolve(path));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

interface PagePng {
  imagePath: string;
  width: number;
  height: number;
  png: Buffer;
}

/** A page drawn before, or null when it must be drawn (again). */
function readPagePng(imagePath: string): PagePng | null {
  const png = readCachedPng(imagePath);
  return png && { imagePath, width: png.readUInt32BE(16), height: png.readUInt32BE(20), png };
}

type MarkKind = 'mark' | 'note' | `of-${string}`;

/** The same words of a page have one mark of a kind, whoever asks for it and however often. */
const markId = (
  { projectId, id: resourceId, sha256 }: Resource,
  { pageNum, spot }: Placed,
  kind: MarkKind,
): string =>
  computeDeterministicCropId({
    projectId,
    resourceId,
    sha256,
    pageNum,
    spot,
    dpi: CAPTURE_DPI,
    kind,
  });

const NO_SUCH_COMMENT = 'There is no such comment of yours in this file.';
const NO_SUCH_PASSAGE = 'Nothing in this file has this cropId.';
/** Of a place that they made a highlight of, with a note of their own. */
const IS_THEIRS =
  'The learner made this passage a highlight of their own: write in its note with append_to_note.';
const HOLDS_THEIR_WORDS =
  'It holds what the learner said there, so only they take it off. You can change your own words.';

/** Where the tutor's mark is in a text, or why it is nowhere. */
function placeInText(file: TextFile, mark: TutorMarkInput, takesFirst: boolean): PlaceToMark {
  const { pageNum } = mark;
  if (pageNum > file.pageStarts.length) return { problem: { status: 'no_page' } };
  if ('bbox' in mark) return { problem: { status: 'is_text' } };
  const place =
    'picture' in mark
      ? file.pictureOn(pageNum, mark.picture)
      : file.findPassage(pageNum, mark, takesFirst);
  if (!place) return { problem: { status: 'no_picture' } };
  if ('status' in place) return { problem: place };
  const text = place.picture === undefined ? file.wordsAt(place) : file.altOf(place);
  const spot = { in: 'text' as const, ...place };
  return { spot: { pageNum, spot }, text, continues: false, at: null };
}

export class LibraryService {
  readonly texts: TextFiles;
  private readonly db: FairuzDatabase;
  private readonly paths: FairuzStoragePaths;
  private readonly pdfium: PdfiumService;
  readonly uploads: UploadStore;
  readonly givenFiles: GivenFiles;
  readonly office: OfficeApp;
  private readonly webPageOpener: WebPageOpener | undefined;
  private readonly laidOut: LaidOut;
  private readonly officePages: OfficePages;
  private lastPageDrawn: Promise<unknown> = Promise.resolve();
  private readonly pictureTexts: PictureTexts | null;
  private readingPages: Promise<void> | null = null;
  /** Files that nothing uses, kept until a backup is done with them. */
  private held: Set<string> | null = null;
  /** Asked to read while already reading: what changed since may have been passed over. */
  private readAgain = false;
  private forgettingWords: Promise<void> | null = null;
  /** Something was deleted while the words of others were being taken out. */
  private forgetAgain = false;
  private closed = false;

  constructor(
    db: FairuzDatabase,
    paths: FairuzStoragePaths,
    pdfium: PdfiumService,
    /** Empty when no desktop app started the server: nothing of a text can be drawn then. */
    shell: Shell = {},
    office: OfficeApp = new OfficeApp({ dir: paths.officeDir }),
    webPageOpener?: WebPageOpener,
    givenFiles: GivenFiles = new GivenFiles(),
    /** Left out, pages that are pictures stay without text. */
    pictures?: { reader: PictureReader; onRead: (resource: Resource, pageNum?: number) => void },
  ) {
    this.db = db;
    this.paths = paths;
    this.pdfium = pdfium;
    this.office = office;
    this.webPageOpener = webPageOpener;
    this.givenFiles = givenFiles;
    this.uploads = new UploadStore(paths.uploadsDir);
    this.texts = new TextFiles(db);
    this.pictureTexts = pictures ? new PictureTexts({ db, ...pictures }) : null;
    this.laidOut = new LaidOut(paths.printingDir, pdfium, shell);
    this.officePages = new OfficePages(
      new OfficeConverter(office, paths.printingDir),
      this.laidOut,
    );
  }

  /** Files of imports that never finished, because Fairuz stopped, and what an upgrade let go. */
  removeAbandonedFiles(): void {
    this.uploads.removeAbandoned();
    this.laidOut.removeAbandoned();
    this.eraseInkedPages();
    this.eraseLeftOverPictures();
    this.eraseCopies();
    this.forgetDeletedWords();
  }

  /** Where a file on the disk is already, in every project that has it. Nothing is added. */
  async sameAs(path: string): Promise<SameResourcesResult> {
    const sha256 = await sha256Of(path);
    return { sha256, resources: this.db.resourcesMadeFrom(sha256) };
  }

  /** An upload is for one import, whatever comes of it: whoever tries again sends it again. */
  async importResource(input: FileToAdd): Promise<Resource> {
    try {
      return await this.addGivenFile(input);
    } finally {
      if (input.uploadId) this.uploads.discard([input.uploadId]);
    }
  }

  private async addGivenFile(input: FileToAdd): Promise<Resource> {
    this.requireProject(input.projectId);

    let bytes: Buffer;
    let resolvedSourcePath: string | null = null;
    if (input.sourcePath) {
      resolvedSourcePath = resolve(input.sourcePath);
      if (!existsSync(resolvedSourcePath)) {
        throw userError(
          'pdf_file_missing',
          { path: resolvedSourcePath },
          `PDF file not found: ${resolvedSourcePath}`,
        );
      }
      bytes = await readFile(resolvedSourcePath);
    } else if (input.uploadId) {
      bytes = await readFile(this.uploads.pathOf(input.uploadId));
    } else {
      throw new Error('Either sourcePath or uploadId is required');
    }

    const { projectId, titleIsOwn } = input;
    // Its ending says how it is read, so for a file on disk the window has no say in it.
    const fileName = resolvedSourcePath
      ? basename(resolvedSourcePath)
      : (input.fileName ?? 'Untitled.pdf');
    const title = input.title ?? defaultTitle(fileName);
    const ending = extname(fileName).toLowerCase();
    const from = cameFrom(resolvedSourcePath ?? input.cameFrom ?? fileName);
    return this.addFile({ projectId, title, titleIsOwn, cameFrom: from }, bytes, ending);
  }

  /** Makes one document of the pictures, a page each. */
  async importImages(input: ImportImagesInput): Promise<Resource> {
    try {
      return await this.addPictures(input);
    } finally {
      this.uploads.discard(input.pages.map((page) => page.uploadId));
    }
  }

  private async addPictures(input: ImportImagesInput): Promise<Resource> {
    this.requireProject(input.projectId);
    const total = input.pages.reduce((sum, { uploadId }) => sum + this.uploads.sizeOf(uploadId), 0);
    if (total > MAX_IMAGES_MB * 1024 * 1024) {
      throw userError('file_too_large', { maxMb: MAX_IMAGES_MB }, `Images take ${total} bytes`);
    }
    const bytes = await this.pdfium.imagesToPdf(input.pages.length, async (index) => {
      const { uploadId, turns } = input.pages[index]!;
      return { bytes: await readFile(this.uploads.pathOf(uploadId)), turns };
    });
    const { projectId, title, titleIsOwn } = input;
    const place = input.fileId ? this.givenFiles.take(input.fileId) : input.cameFrom;
    const from = place ? cameFrom(place) : null;
    return this.addPdf({ projectId, kind: 'images', title, titleIsOwn, cameFrom: from, bytes });
  }

  /** Makes a document of a web page, or adds the file that the link leads to. */
  async importWebPage(input: ImportWebPageInput): Promise<Resource> {
    const { projectId, titleIsOwn } = input;
    this.requireProject(projectId);
    const found = await openOnWeb(input.address, this.webPageOpener, this.paths.printingDir);
    if (found.kind === 'file') {
      const { address, fileName, type, bytes } = found;
      const names = [fileName, new URL(address).pathname];
      const ending =
        names.map((name) => extname(name).toLowerCase()).find((end) => ENDINGS.has(end)) ??
        ENDINGS_BY_TYPE[type];
      if (!ending) throw userError('link_unsupported', {}, `${address} is a file of type ${type}`);
      const title = input.title ?? defaultTitle(fileName);
      return this.addFile(
        { projectId, title, titleIsOwn, webAddress: plainAddress(address) },
        bytes,
        ending,
      );
    }
    const webAddress = plainAddress(found.page.address);
    // It brings the largest of our packages, which the app would wait for each time it starts.
    const { readWebPage } = await import('../documents/web-page.ts');
    const { title, document } = readWebPage(found.page, webAddress);
    return this.addText({
      projectId,
      kind: 'web',
      title: input.title ?? title.slice(0, 240),
      titleIsOwn,
      webAddress,
      bytes: savePage(found.page),
      ending: SAVED_PAGE_ENDING,
      document,
    });
  }

  private async addFile(about: NewFile, bytes: Buffer, ending: string): Promise<Resource> {
    const text = TEXT_KINDS[ending];
    if (text) {
      const document = text.read(bytes);
      return this.addText({ ...about, kind: text.kind, bytes, ending, document });
    }
    if (TABLES.has(ending) || OFFICE_TABLES.has(ending)) {
      const isRead = TABLES.has(ending);
      const table = isRead ? bytes : await this.officePages.table(bytes, ending);
      const document = await readTable(table, isRead ? ending : '.xlsx');
      return this.addText({ ...about, kind: 'table', bytes, ending, document });
    }
    const kind = OFFICE_KINDS[ending];
    if (!kind) return this.addPdf({ ...about, kind: 'pdf', bytes });
    const pages = await this.officePages[kind](bytes, ending);
    return this.addPdf({ ...about, kind, bytes: pages, original: { bytes, ending } });
  }

  private requireProject(projectId: string): void {
    if (!this.db.hasProject(projectId)) {
      throw userError('project_not_found', {}, `Project not found: ${projectId}`);
    }
  }

  /** For after a wait: it can have been removed meanwhile. */
  private requireResource(resourceId: string): void {
    if (!this.db.getResource(resourceId)) {
      throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
    }
  }

  /** Draws on the pages of a file, or erases. */
  async changeInk(resourceId: string, change: InkChange): Promise<Resource> {
    this.requireResource(resourceId);
    const resource = this.db.getResource(resourceId)!;
    const text = change.add.length > 0 ? await this.openText(resource) : null;
    const pageCount = resource.pageCount;
    const pages = new Map<InkStroke, InkPages>();
    for (const stroke of change.add) {
      const { id, pageNum, on } = stroke;
      if (pageNum > pageCount) {
        const range = `Page ${pageNum} out of range (1..${pageCount})`;
        throw userError('page_out_of_range', { pageNum, pageCount }, range);
      }
      const keepsShape = !text || text.file.sizeOfPage(pageNum) !== null;
      const own: InkPages | null = keepsShape ? [pageNum, pageNum] : null;
      const under = on ? (text?.file.pagesUnder(on, pageNum) ?? null) : own;
      if (!under) throw new Error(`Stroke ${id} is on nothing that ${resourceId} has`);
      pages.set(stroke, under);
    }
    this.requireResource(resourceId);
    this.db.ink.change(resourceId, change, (stroke) => pages.get(stroke)!);
    return resource;
  }

  private async addPdf(input: NewPdf): Promise<Resource> {
    const { bytes, title } = input;
    const digest = sha256Hex(bytes);
    const inspection = await this.pdfium.inspectPdf(bytes, PAGES_READ_AT_IMPORT, IMPORT_READING_MS);

    const isSlides = input.kind === 'slides';
    // A slide says as much by where things are and what is drawn as by its words.
    const captureProfile = isSlides ? 'vision_first' : inspection.captureProfile;
    const toc = isSlides
      ? inspection.toc.filter(({ title }) => !UNTITLED_SLIDE.test(title))
      : inspection.toc;

    // It can have been deleted meanwhile. From here to the row nothing else runs: a file on disk
    // without a row could be erased with another project that has the same one.
    this.requireProject(input.projectId);
    const filePath = this.keepFile(this.paths.pdfsDir, bytes, '.pdf');
    const { original } = input;
    const originalPath =
      original && this.keepFile(this.paths.originalsDir, original.bytes, original.ending);

    // All or nothing: a PDF without its pages would look like a scan for good.
    const resource = this.db.transaction(() => {
      const created = this.db.insertResource({
        projectId: input.projectId,
        title,
        titleIsOwn: input.titleIsOwn,
        kind: input.kind,
        cameFrom: input.cameFrom ?? null,
        sha256: digest,
        filePath,
        originalPath: originalPath ?? null,
        webAddress: input.webAddress ?? null,
        captureProfile,
        scriptDirection: inspection.scriptDirection,
        isScanned: inspection.isScanned,
        pageCount: inspection.pageCount,
        toc,
      });

      this.db.replacePageTexts(created.id, inspection.samplePages);
      this.db.savePageLabels(created.id, inspection.pageLabels);
      return created;
    });
    this.readRemainingPages();

    return resource;
  }

  /**
   * Adds a file with a text of its own. It stays the file it is; beside it goes its text as it
   * was read now, cut into pages, since everything that will ever refer to it counts its letters.
   */
  private async addText(input: NewText): Promise<Resource> {
    const { bytes, title, document, ending } = input;
    const parts = readingParts(document);
    // All of a table is shown.
    const unseen = document.sheets
      ? []
      : await this.laidOut.unseenIn(looksOfParts(parts), document.assets);
    const text = textOf(document, parts, unseen);
    const { starts, labels } = cutText(text);
    const { pages, ...inspection } = inspectText(new TextFile(text, starts), text);

    // As in `addPdf`: from here to the row nothing else runs.
    this.requireProject(input.projectId);
    const filePath = this.keepFile(this.paths.originalsDir, bytes, ending);
    const path = this.keepFile(this.paths.originalsDir, packText(text), SAVED_TEXT_ENDING);
    const resource = this.db.transaction(() => {
      const created = this.db.insertResource({
        projectId: input.projectId,
        title,
        titleIsOwn: input.titleIsOwn,
        kind: input.kind,
        cameFrom: input.cameFrom ?? null,
        sha256: sha256Hex(bytes),
        filePath,
        text: { path, pageStarts: starts },
        webAddress: input.webAddress ?? null,
        ...inspection,
      });
      this.db.replacePageTexts(created.id, pages);
      this.db.savePageLabels(created.id, labels);
      return created;
    });
    this.readRemainingPages();
    return resource;
  }

  /** Null for a PDF. Throws when the text is gone, which the learner has to be told. */
  private async openText(resource: Resource): Promise<OpenText | null> {
    if (!hasOwnText(resource.kind)) return null;
    const open = await this.texts.open(resource.id);
    if (open) return open;
    throw userError(
      'pdf_file_missing',
      { path: resource.filePath },
      `The text of a file is missing or damaged: ${resource.filePath}`,
    );
  }

  /** Path of a file in the library, which is named after what is in it. */
  private keepFile(dir: string, bytes: Buffer, ending: string): string {
    mkdirSync(dir, { recursive: true });
    const path = join(dir, `${sha256Hex(bytes)}${ending}`);
    ensureFileContent(path, bytes);
    return path;
  }

  /** Deletes a project with everything in it. What runs in it has to be stopped first. */
  async deleteProject(projectId: string): Promise<void> {
    const files = this.db.listResources(projectId).map(({ id }) => id);
    const unused = this.db.deleteProject(projectId);
    if (!unused) throw userError('project_not_found', {}, `Project not found: ${projectId}`);
    this.eraseUnused(unused);
    this.eraseInkedPages(files);
    this.forgetDeletedWords();
    try {
      const workspace = resolveProjectWorkspaceDir(this.paths.workspacesDir, projectId);
      // A command line tool that was just stopped may hold on to it for a moment.
      await removeWithRetry(workspace);
    } catch (err) {
      console.warn('[fairuz] could not erase the workspace of a deleted project:', err);
    }
  }

  /** Deletes a file with its highlights and their notes. */
  deleteResource(resourceId: string): void {
    const projectId = this.db.getResource(resourceId)?.projectId;
    const passages = this.db.cropIdsOf(resourceId);
    const drawings = this.db.tutorDrawings.list(resourceId).map(({ id }) => id);
    const unused = this.db.deleteResource(resourceId);
    if (!unused || !projectId) {
      throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
    }
    this.eraseUnused(unused);
    this.eraseInkedPages([resourceId]);
    this.eraseCopiesOf(projectId, [...passages, ...drawings, `page_${resourceId}`]);
    this.forgetDeletedWords();
  }

  /** See `FairuzDatabase.removeHighlight`. Its pictures go at once, unless something needs them. */
  removeHighlight(
    { id, projectId }: Crop,
    options?: { keepNote?: boolean },
  ): ReturnType<FairuzDatabase['removeHighlight']> {
    const outcome = this.db.removeHighlight(id, options);
    this.eraseUnused({ paths: outcome.unusedFiles, pdfs: [] });
    if (!this.db.getCrop(id)) this.eraseCopiesOf(projectId, [id]);
    return outcome;
  }

  /** At once after the deletion, so that nothing takes one of them up in between. */
  private eraseUnused({ paths, pdfs }: UnusedFiles): void {
    const { pdfsDir, originalsDir, cropsDir, drawingsDir } = this.paths;
    const pages = pdfs.map(pagePicturesOf);
    const pictures =
      pages.length > 0 && existsSync(cropsDir)
        ? readdirSync(cropsDir).filter((name) => pages.some((start) => name.startsWith(start)))
        : [];
    for (const path of [...paths, ...pictures.map((name) => join(cropsDir, name))]) {
      const isOurs = [pdfsDir, originalsDir, cropsDir, drawingsDir].some((dir) =>
        isInside(dir, path),
      );
      if (isOurs) this.eraseOrHold(path);
    }
  }

  private eraseOrHold(path: string): void {
    if (this.held) this.held.add(path);
    else this.erase(path);
  }

  /**
   * Erases the pictures of whole pages with ink on them, of all files or of these. Nothing refers to
   * one: it is made when the tutor looks at the page, and again once the ink has changed.
   */
  private eraseInkedPages(resourceIds?: readonly string[]): void {
    const { cropsDir } = this.paths;
    if (!existsSync(cropsDir)) return;
    const starts = resourceIds?.map(inkedPagesOf) ?? [INKED_PAGES];
    for (const name of readdirSync(cropsDir)) {
      if (starts.some((start) => name.startsWith(start))) this.erase(join(cropsDir, name));
    }
  }

  /**
   * Pictures that nothing names any more: of passages that are gone, or from before more was drawn
   * over them, and of pages of files that are gone. Only at a start: a reply that is starting can
   * still have the older picture of a passage, which its message will name. PDFs, originals and
   * attached pictures stay, also without a row: they can't be made again, and an older database that
   * was put back by hand does not name the newer ones.
   */
  private eraseLeftOverPictures(): void {
    const { cropsDir } = this.paths;
    if (!existsSync(cropsDir)) return;
    const used = this.db.usedFiles();
    const pages = new Set(this.db.fileHashes().map(pagePicturesOf));
    for (const name of readdirSync(cropsDir)) {
      const path = join(cropsDir, name);
      const page = PAGE_PICTURE.exec(name)?.[1];
      const isLeftOver = page
        ? !pages.has(page)
        : UNFINISHED_PICTURE.test(name) || (PASSAGE_PICTURE.test(name) && !used.has(path));
      if (isLeftOver) this.eraseOrHold(path);
    }
  }

  /** What was put in the workspaces of CLIs for replies that are over. The next one gets its own. */
  private eraseCopies(): void {
    const { workspacesDir } = this.paths;
    if (!existsSync(workspacesDir)) return;
    for (const project of readdirSync(workspacesDir, { withFileTypes: true })) {
      if (!project.isDirectory()) continue;
      // Of a link that a CLI put in the place of one, only the link goes.
      for (const name of COPIES) {
        this.erase(join(workspacesDir, project.name, name), { recursive: true });
      }
    }
  }

  /** The same of some passages and pages, at once. A reply that is running keeps all others. */
  private eraseCopiesOf(projectId: string, owners: readonly string[]): void {
    const dir = join(projectWorkspaceDir(this.paths.workspacesDir, projectId), 'crops');
    if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
    const starts = owners.flatMap((id) => [`${id}.`, `${id}_`]);
    for (const name of readdirSync(dir)) {
      if (starts.some((start) => name.startsWith(start))) this.erase(join(dir, name));
    }
  }

  private erase(path: string, { recursive = false } = {}): void {
    try {
      rmSync(path, { force: true, recursive });
    } catch (err) {
      // The learner's work is gone as asked; only the space it took is not free yet.
      console.warn('[fairuz] could not erase a file nothing uses anymore:', err);
    }
  }

  /**
   * From now on, files of what is deleted stay on the disk, for a backup that names them. Call what
   * it gives when that is over: those that nothing took up again meanwhile are erased then.
   */
  holdFiles(): () => void {
    const held = new Set<string>();
    this.held = held;
    return () => {
      this.held = null;
      for (const path of held) if (!this.db.isFileUsed(path)) this.erase(path);
    };
  }

  /**
   * Makes every page searchable: indexes page texts that are not yet, then reads the pages
   * of long PDFs that an import left out. A few at a time, so that the app keeps answering.
   */
  readRemainingPages(): void {
    if (this.closed) return;
    this.readAgain = this.readingPages !== null;
    if (this.readAgain) return;
    this.readingPages = this.readPagesInSteps()
      .catch((err: unknown) => console.warn('[fairuz] reading pages for search failed:', err))
      .finally(() => {
        this.readingPages = null;
        if (this.readAgain) this.readRemainingPages();
        else this.pictureTexts?.wake();
      });
  }

  /** In the background, and beside the reading of pages, which can take hours. */
  private forgetDeletedWords(): void {
    if (this.closed) return;
    this.forgetAgain = this.forgettingWords !== null;
    if (this.forgetAgain) return;
    this.forgettingWords = this.db.search
      .forgetDeletedWords(async () => {
        await pause();
        return !this.closed;
      })
      .catch((err: unknown) => {
        console.warn('[fairuz] could not take deleted words out of the search:', err);
      })
      .finally(() => {
        this.forgettingWords = null;
        if (this.forgetAgain) this.forgetDeletedWords();
      });
  }

  /** Stops the background work; it goes on from there at the next start. */
  async close(): Promise<void> {
    this.closed = true;
    this.texts.close();
    await this.officePages.close();
    await this.pictureTexts?.close();
    await this.readingPages;
    await this.forgettingWords;
  }

  private async readPagesInSteps(): Promise<void> {
    while (!this.closed && this.db.search.indexPages(PAGES_PER_STEP)) await pause();
    const skipped = this.db.unreadablePdfs;
    skipped.clear();
    while (!this.closed) {
      const next = this.db.listPartlyReadResources().find((r) => !skipped.has(r.resourceId));
      const resource = next && this.db.getResource(next.resourceId);
      if (!next || !resource) return;
      const bytes = await this.readWholeFile(resource).catch(() => null);
      if (!bytes) {
        skipped.add(next.resourceId);
        continue;
      }
      for (let page = next.nextPage; !this.closed;) {
        const pages = await this.pdfium
          .readPageTexts(bytes, page, PAGES_PER_STEP, STEP_READING_MS)
          .catch(() => []);
        // The PDF was removed or replaced meanwhile, or it ends before the page count says.
        const current = this.db.getResource(resource.id);
        const goesOn = this.db
          .listPartlyReadResources()
          .some((r) => r.resourceId === resource.id && r.nextPage === page);
        if (current?.sha256 !== resource.sha256 || !goesOn || pages.length === 0) {
          skipped.add(resource.id);
          break;
        }
        this.db.addPageTexts(resource.id, pages);
        await pause();
        page += pages.length;
        if (page > resource.pageCount) break;
      }
    }
  }

  /** A PDF's bytes, or null when the file in the library is damaged: its pages would be wrong. */
  private async readWholeFile(resource: Resource): Promise<Buffer | null> {
    const bytes = await readFile(resource.filePath);
    return sha256Hex(bytes) === resource.sha256 ? bytes : null;
  }

  /**
   * Creates an adaptive capture:
   * - Renders and keeps a deterministic HiDPI PNG when the capture needs a picture (`needsPicture`);
   *   otherwise stores the quoted text and where it is.
   * - Supports both `Ask (new thread)` and `+ Add to current thread` (multi-capture).
   */
  /** `byTutor`: a crop the tutor made with `crop_region`; it never waits in the composer. */
  async createCapture(
    input: CreateCropInput,
    options?: { byTutor?: boolean },
  ): Promise<{ crop: Crop; thread: Thread | null }> {
    const resource = this.db.getResource(input.resourceId);
    if (!resource) {
      throw userError('resource_not_found', {}, `Resource not found: ${input.resourceId}`);
    }
    if (resource.projectId !== input.projectId) {
      throw new Error(`Resource ${input.resourceId} does not belong to project ${input.projectId}`);
    }
    const picture = await this.needsPicture(resource, input);
    const { pageNum, extractedText, written } = await this.whatIsAt(resource, input);
    const { spot } = input;
    const cropId = computeDeterministicCropId({
      projectId: input.projectId,
      resourceId: resource.id,
      sha256: resource.sha256,
      pageNum,
      spot,
      dpi: input.dpi,
    });
    const savePicture = picture
      ? await this.pictureOf({ ...input, pageNum }, resource).catch((err: unknown) => {
          // The picture is all there is of an area of a page. In a text there are its words, or
          // what the file says that a picture shows.
          if (spot.in === 'page') throw err;
          console.warn('[fairuz] a passage goes without its picture:', err);
          return null;
        })
      : null;
    this.requireResource(resource.id);
    // From here to the row nothing else runs.
    const imagePath = savePicture?.() ?? null;

    let thread: Thread | null = null;
    let targetThreadId: string | null = input.threadId ?? null;
    if (input.createNewThread) {
      const snippetTitle = threadTitleFromText(extractedText) || `${resource.title}, p. ${pageNum}`;
      thread = this.db.createThread({
        projectId: input.projectId,
        scope: 'anchor',
        title: input.title ?? snippetTitle,
        resourceId: resource.id,
        pageNum,
        pinned: false,
        ai: input.ai,
      });
      targetThreadId = thread.id;
    } else if (targetThreadId) {
      thread = this.db.getThread(targetThreadId);
      if (!thread) {
        throw userError('chat_not_found', {}, `Thread not found: ${targetThreadId}`);
      }
      if (thread.projectId !== input.projectId) {
        throw new Error(`Thread ${targetThreadId} does not belong to project ${input.projectId}`);
      }
    }

    const crop = this.db.insertCrop({
      id: cropId,
      projectId: input.projectId,
      resourceId: resource.id,
      threadId: targetThreadId,
      pageNum,
      spot,
      dpi: input.dpi,
      captureKind: input.captureKind,
      imagePath,
      extractedText,
      written,
      source: options?.byTutor ? 'tutor_look' : undefined,
      picture,
    });

    if (targetThreadId) {
      thread = this.db.getThread(targetThreadId);
    }

    return { crop, thread };
  }

  /**
   * Marks passages for the tutor, each by its words or as a part of the page. `replace` takes
   * its earlier marks in the file off, unless none of the new ones could be made. Its notes in the
   * margin stay: they are what was read together, also with words of the learner's.
   */
  async markPassages(
    resource: Resource,
    marks: readonly TutorMarkInput[],
    { replace = false, madeIn = null }: { replace?: boolean; madeIn?: string | null } = {},
  ): Promise<{ outcomes: MarkOutcome[]; removed: number }> {
    const places = marks.length > 0 ? await this.placesToMark(resource, marks) : [];
    this.requireResource(resource.id);
    const isAnyFound = places.some((place) => 'spot' in place);
    return this.db.transaction(() => {
      const earlier =
        replace && (isAnyFound || marks.length === 0)
          ? this.db.listCrops({
              projectId: resource.projectId,
              resourceId: resource.id,
              kind: 'marks',
            })
          : [];
      const outcomes = places.map((place): MarkOutcome => {
        if (!('spot' in place)) return place;
        const { spot, text, continues } = place;
        return { crop: this.putMark(resource, spot, text, 'mark', { madeIn }), continues };
      });
      const made = new Set(outcomes.flatMap((one) => ('crop' in one ? [one.crop.id] : [])));
      // Those that are marked again stay the marks of who made them, too.
      const ids = earlier.flatMap(({ id, marginNote }) => (marginNote || made.has(id) ? [] : id));
      this.db.changeMarks(ids, 'removed');
      return { outcomes, removed: ids.length };
    });
  }

  /**
   * A note of the tutor's in the margin of a passage, as a mark of its own. In place of an
   * earlier one on the same words, it keeps what the learner said there.
   */
  putNote(
    resource: Resource,
    spot: Placed,
    passage: string,
    text: string,
    { said, madeIn = null }: { said?: string; madeIn?: string | null } = {},
  ): Crop {
    // Not from one that was taken off: that is over, with all that was said there.
    const [there] = this.db.listShownCrops([markId(resource, spot, 'note')]);
    const { id } = this.putMark(resource, spot, passage, 'note', { madeIn });
    const note = { text, said: said ?? there?.marginNote?.said ?? '' };
    return this.db.setMarginNote(id, note, { by: madeIn, isNew: !there })!;
  }

  /** Writes what the tutor says at passages, each by itself: what can't be there keeps no other out. */
  async commentOn(
    resource: Resource,
    comments: readonly CommentToWrite[],
    /** The turn of the reply that writes them. */
    madeIn: string | null = null,
  ): Promise<CommentOutcome[]> {
    const marks = comments.flatMap((one) => ('mark' in one ? one.mark : []));
    const places = marks.length > 0 ? await this.placesToMark(resource, marks) : [];
    this.requireResource(resource.id);
    const write = (
      { place, passage, continues }: { place: Placed; passage: string; continues: boolean },
      text: string,
      said?: string,
    ): CommentOutcome => {
      const isNew = this.db.listShownCrops([markId(resource, place, 'note')]).length === 0;
      const crop = this.putNote(resource, place, passage, text, { said, madeIn });
      return crop.marginNote ? { crop, continues, isNew } : { why: IS_THEIRS };
    };
    return this.db.transaction(() =>
      comments.map((one): CommentOutcome => {
        if ('cropId' in one) {
          const own = this.commentOfTutor(resource, one.cropId);
          if (own) {
            const { text, said } = own.marginNote;
            const next = { text: one.text ?? text, said: one.said ?? said };
            const crop = this.db.setMarginNote(own.id, next, { by: madeIn })!;
            return { crop, continues: false };
          }
          const passage = this.db.getCrop(one.cropId);
          if (passage?.resourceId !== resource.id) return { why: NO_SUCH_PASSAGE };
          if (!one.text) return { why: 'There is no comment of yours, so it needs `comment`.' };
          const { extractedText } = passage;
          const at = { place: passage, passage: extractedText, continues: false };
          return write(at, one.text, one.said);
        }
        const place = places[marks.indexOf(one.mark)]!;
        if ('problem' in place) return place;
        const { spot, text: words, continues } = place;
        return write({ place: spot, passage: words, continues }, one.text, one.said);
      }),
    );
  }

  /** Takes comments of the tutor's off, but for those that hold words of the learner's. */
  removeComments(resource: Resource, cropIds: readonly string[]) {
    const notRemoved: { cropId: string; why: string }[] = [];
    const ids = [...new Set(cropIds)].filter((cropId) => {
      const crop = this.commentOfTutor(resource, cropId);
      const why = !crop ? NO_SUCH_COMMENT : crop.marginNote.said ? HOLDS_THEIR_WORDS : null;
      if (why) notRemoved.push({ cropId, why });
      return !why;
    });
    this.db.changeMarks(ids, 'removed');
    return { removed: ids, notRemoved };
  }

  private commentOfTutor(resource: Resource, cropId: string) {
    const [crop] = this.db.listShownCrops([cropId]);
    const { marginNote = null } = crop ?? {};
    if (!crop || crop.resourceId !== resource.id || !marginNote || marginNote.pluginId) return null;
    return { ...crop, marginNote };
  }

  /**
   * The mark where items of a plugin have notes. What is said there is up to `MarginNotes`: more
   * than one can have a note on the same words, and each plugin has a mark of its own.
   */
  putPlaceOfNotes(resource: Resource, spot: Placed, passage: string, pluginId: string): Crop {
    return this.putMark(resource, spot, passage, `of-${pluginId}`, { pluginId });
  }

  /** A mark of the tutor's, where `placesToMark` found it. */
  private putMark(
    resource: Resource,
    { pageNum, spot }: Placed,
    text: string,
    kind: MarkKind,
    by: { pluginId?: string; madeIn?: string | null },
  ): Crop {
    const isPassage = spot.in === 'text' ? spot.picture === undefined : spot.boxes.length > 0;
    return this.db.insertCrop({
      id: markId(resource, { pageNum, spot }, kind),
      projectId: resource.projectId,
      resourceId: resource.id,
      threadId: null,
      pageNum,
      spot,
      dpi: CAPTURE_DPI,
      captureKind: isPassage ? 'text_highlight' : 'crop',
      imagePath: null,
      extractedText: text,
      source: 'tutor_mark',
      ...by,
    });
  }

  /** For each passage, why it is not to be found in the file, or null when it is there. */
  async whyNotFound(
    resource: Resource,
    passages: readonly TutorMarkInput[],
  ): Promise<Array<MarkProblem | null>> {
    const places = await this.placesToMark(resource, passages);
    return places.map((place) => ('problem' in place ? place.problem : null));
  }

  /**
   * Where each mark goes on its page, or why it cannot go anywhere. With `takesFirst`, words that are
   * there several times mean the first of those places.
   */
  async placesToMark(
    resource: Resource,
    marks: readonly TutorMarkInput[],
    { takesFirst = false }: { takesFirst?: boolean } = {},
  ): Promise<PlaceToMark[]> {
    const text = await this.openText(resource);
    if (text) return marks.map((mark) => placeInText(text.file, mark, takesFirst));
    const pdfBytes = await this.readWholeFile(resource).catch(() => null);
    if (!pdfBytes) {
      throw new Error(
        `${JSON.stringify(resource.title)} is missing or damaged, so nothing can be marked in it.`,
      );
    }
    const isOnPage = ({ pageNum }: TutorMarkInput) => pageNum <= resource.pageCount;
    const byWords = marks.flatMap((mark) =>
      'firstWords' in mark && isOnPage(mark) ? [{ pageNum: mark.pageNum, passage: mark }] : [],
    );
    const found = await this.pdfium.findPassages(
      pdfBytes,
      byWords,
      seenIn(this.db, resource.id).chars,
      takesFirst,
    );
    const matches = new Map(
      byWords.map(({ passage }, i) => [passage as TutorMarkInput, found[i]!]),
    );
    return Promise.all(
      marks.map(async (mark): Promise<PlaceToMark> => {
        const { pageNum } = mark;
        if (!isOnPage(mark)) return { problem: { status: 'no_page' } };
        if ('picture' in mark) return { problem: { status: 'is_pdf' } };
        if ('bbox' in mark) {
          const { x, y } = mark.bbox;
          const width = Math.min(mark.bbox.width, 1 - x);
          const height = Math.min(mark.bbox.height, 1 - y);
          if (width <= 0 || height <= 0) return { problem: { status: 'no_page' } };
          const bbox = { x, y, width, height };
          const text = await this.textInArea(resource.id, pdfBytes, pageNum, bbox);
          const spot = { in: 'page' as const, bbox, boxes: [] };
          return { spot: { pageNum, spot }, text: text.trim(), continues: false, at: null };
        }
        const match = matches.get(mark)!;
        if (match.status !== 'found') return { problem: match };
        const { boxes, text, continues, at } = match;
        const spot = { in: 'page' as const, bbox: boxes.reduce(union), boxes };
        return { spot: { pageNum, spot }, text, continues, at };
      }),
    );
  }

  /** Whether a spot that was saved is one of this file. */
  async hasSpot(resource: Resource, { pageNum, spot }: Placed): Promise<boolean> {
    if (pageNum > resource.pageCount) return false;
    const text = await this.openText(resource);
    return spot.in === 'text' ? text !== null && text.file.has(spot) : text === null;
  }

  /** The top of a page, for a note about what begins there. Null for a page that is not there. */
  async headOfPage(
    resource: Resource,
    pageNum: number,
  ): Promise<{ spot: Placed; text: string } | null> {
    if (pageNum > resource.pageCount) return null;
    const text = await this.openText(resource);
    if (!text) {
      return { spot: { pageNum, spot: { in: 'page', bbox: HEAD_OF_PAGE, boxes: [] } }, text: '' };
    }
    const { file } = text;
    const place = file.headOf(pageNum);
    const words = place && (place.picture === undefined ? file.wordsAt(place) : file.altOf(place));
    return place && { spot: { pageNum, spot: { in: 'text', ...place } }, text: words ?? '' };
  }

  /** What the learner makes of what is on their pages: see `FairuzDatabase.changeMarks`. */
  async changeMarks(
    cropIds: readonly string[],
    to: 'removed' | 'mark' | 'highlight',
  ): Promise<Crop[]> {
    const changed = this.db.changeMarks(cropIds, to);
    if (to !== 'highlight') return changed;
    for (const crop of changed) {
      const resource = this.db.getResource(crop.resourceId);
      // Like any highlight, it has a picture where its text alone would lose something. Without its
      // file it still is one.
      if (resource && (await this.needsPicture(resource, crop))) {
        await this.addPicture(crop).catch(() => {});
      }
    }
    return changed.map((crop) => this.db.getCrop(crop.id) ?? crop);
  }

  /** What the learner has selected in a text, as the tutor gets the pages of it. */
  async asToldToTutor(view?: ActiveViewContext): Promise<ActiveViewContext | undefined> {
    if (view?.kind !== 'pdf' || view.selection?.spot?.in !== 'text') return view;
    const text = await this.texts.open(view.resourceId);
    const { spot } = view.selection;
    if (!text?.file.has(spot)) return { ...view, selection: undefined };
    const { file } = text;
    const isPicture = spot.picture !== undefined;
    const words = isPicture
      ? file.altOf(spot)
      : (file.markdownAt(spot) ?? wordsOf(file, spot, view.selection.extractedText));
    const picture = file.numberOf(spot) ?? undefined;
    return {
      ...view,
      pageNum: file.pageOf(spot),
      selection: { ...view.selection, extractedText: words, picture },
    };
  }

  /** The page of a capture, its words, and those in Markdown where words alone lose something. */
  private async whatIsAt(
    resource: Resource,
    {
      pageNum,
      spot,
      extractedText = '',
    }: Pick<CreateCropInput, 'pageNum' | 'spot'> & {
      extractedText?: string;
    },
  ): Promise<{ pageNum: number; extractedText: string; written: string | null }> {
    const text = await this.openText(resource);
    if ((spot.in === 'text') !== (text !== null)) {
      throw new Error(`Not a place in a file like ${resource.id}: ${spot.in}`);
    }
    const given = extractedText.trim();
    if (spot.in === 'text') {
      const { file } = text!;
      if (!file.has(spot)) throw new Error(`Not a place in the text of ${resource.id}`);
      const isPicture = spot.picture !== undefined;
      return {
        pageNum: file.pageOf(spot),
        extractedText: isPicture ? file.altOf(spot) : wordsOf(file, spot, given),
        written: isPicture ? null : file.markdownAt(spot),
      };
    }
    if (given) return { pageNum, extractedText: given, written: null };
    const bytes = await this.readCurrentFile(resource.id);
    const words = await this.textInArea(resource.id, bytes, pageNum, spot.bbox);
    return { pageNum, extractedText: words, written: null };
  }

  /** Whether a capture goes to the tutor with a picture, unless the learner takes it off. */
  private async needsPicture(
    resource: Resource,
    capture: Pick<Crop, 'captureKind' | 'pageNum' | 'spot'> & { attachPng?: boolean },
  ): Promise<boolean> {
    if (capture.captureKind === 'crop' || capture.attachPng === true) return true;
    // Its words say nothing of what was drawn on them.
    if ((await this.inkOver(resource, capture)).strokes.length > 0) return true;
    // Of a text, the tutor gets formulas and tables as they are written.
    return resource.captureProfile === 'vision_first' && !hasOwnText(resource.kind);
  }

  /** What can be seen drawn on the part of the page that the picture of a capture shows. */
  private async inkOver(
    resource: Resource,
    { captureKind, pageNum, spot }: Pick<Crop, 'captureKind' | 'pageNum' | 'spot'>,
  ): Promise<InkOn> {
    if (spot.in === 'page') {
      const box = pictureBox({ captureKind, bbox: spot.bbox });
      const ink = this.db.ink.onPage(resource.id, pageNum);
      const strokes = ink.filter((stroke) => isInkOver(stroke, box, USUAL_ASPECT));
      const tutor = linesOver(this.db.tutorDrawings.keptOn(resource.id, pageNum), box);
      return { ...NO_INK, strokes, tutor };
    }
    const ink = this.db.ink.inPart(resource.id, spot.part);
    // A highlight whose file is gone goes with what was saved.
    const kept = this.db.tutorDrawings.keptOn(resource.id, pageNum);
    const isDrawnOn = ink.length > 0 || kept.length > 0;
    const text = isDrawnOn ? await this.openText(resource).catch(() => null) : null;
    const tutor = text ? tutorOver(kept, spot, text.file) : [];
    if (text && ink.length > 0) {
      const strokes = inkOnPart(ink, ({ on }) => on !== null && text.file.isUnder(on, spot));
      return { ...strokes, tutor };
    }
    // Of a page of a fixed size in a text, the picture is always all of it (`lookOfPlace`).
    const onPage = this.db.ink.onPage(resource.id, pageNum);
    return { ...NO_INK, strokes: onPage.filter(({ on }) => on === null), tutor };
  }

  /** What can be seen drawn on a page. */
  private inkOnPage(resourceId: string, pageNum: number): InkOn {
    const strokes = this.db.ink.onPage(resourceId, pageNum);
    const part = strokes[0]?.on?.part;
    if (part === undefined) return { ...NO_INK, strokes };
    const ids = new Set(strokes.map(({ id }) => id));
    return inkOnPart(this.db.ink.inPart(resourceId, part), ({ id }) => ids.has(id));
  }

  /** The text of a file that has one of its own, and is not a PDF. */
  async fileText(resource: Resource): Promise<TextFile | null> {
    return (await this.openText(resource))?.file ?? null;
  }

  /** The tables of a file with all of their rows, or null for a file that is none. */
  async sheetsOf(resource: Resource): Promise<SheetOnPages[] | null> {
    if (resource.kind !== 'table') return null;
    const { sheets, pageStarts } = (await this.openText(resource))!.file;
    return sheets.map((sheet) => {
      const first = pageStarts.findIndex(({ part }) => part === sheet.part) + 1;
      return { ...sheet, pages: { first, last: first + sheet.parts - 1 } };
    });
  }

  /** The words in a part of a page of a PDF. */
  async wordsInArea(resource: Resource, pageNum: number, area: NormalizedBBox): Promise<string> {
    const bytes = await this.readCurrentFile(resource.id);
    return this.textInArea(resource.id, bytes, pageNum, area);
  }

  /** The lines of running text on a page of a PDF. In a text, all is. */
  async runningLines(resource: Resource, pageNum: number): Promise<NormalizedBBox[]> {
    if (hasOwnText(resource.kind)) return [];
    const bytes = await this.readCurrentFile(resource.id);
    return this.pdfium.runningLines(bytes, pageNum, seenIn(this.db, resource.id).chars);
  }

  /**
   * What the tutor draws on, with what is printed and what the learner drew there: a page that keeps
   * its shape, or a picture of a text.
   */
  async paperOf(
    resource: Resource,
    pageNum: number,
    picture: DrawnPaper['picture'],
  ): Promise<DrawnPaper> {
    const text = await this.openText(resource);
    if (!text) {
      const bytes = await this.readCurrentFile(resource.id);
      const { strokes } = this.inkOnPage(resource.id, pageNum);
      const pixels = await this.pdfium.renderPixels(bytes, pageNum, 72, { strokes });
      return { picture, ...printedOn({ ...pixels, data: pixels.rgba, channels: 4 }) };
    }
    const look = this.lookAt(text, resource.id, pageNum, picture);
    return { picture, ...printedOn(pixelsOf(await this.laidOut.paint(look, await text.assets()))) };
  }

  /** Such a page or picture of a text, with the ink that is on it and lines of the tutor's. */
  private lookAt(
    { file }: OpenText,
    resourceId: string,
    pageNum: number,
    picture: DrawnPaper['picture'],
    tutor: InkOn['tutor'] = [],
  ): Look {
    const ink = this.inkOnPage(resourceId, pageNum);
    if (!picture) {
      const look = lookOfPage(file, pageNum, PAPER_DPI, { ...ink, tutor });
      if (!look) throw new Error(`No page ${pageNum}`);
      return look;
    }
    const place = file.placeOfPicture(picture);
    if (!place) throw new Error('No such picture');
    // What is on the chapter around it stays out: the picture is all that is shown.
    const strokes = ink.strokes.filter(
      ({ on }) => on?.in === 'picture' && on.picture === picture.picture,
    );
    return lookOfPlace(file, place, PAPER_DPI, { ...NO_INK, strokes, tutor });
  }

  /**
   * A part of what the tutor drew on, enlarged, with its lines. Of a text it is always all of the
   * page or the picture.
   */
  async pictureOfDrawing(
    resource: Resource,
    pageNum: number,
    { picture }: Pick<DrawnPaper, 'picture'>,
    lines: readonly UnitLine[],
    region: NormalizedBBox,
  ): Promise<{ imagePath: string; width: number; height: number; region: NormalizedBBox }> {
    const text = await this.openText(resource);
    const tutor = [{ picture: picture?.picture ?? null, lines }];
    const ink = { ...this.inkOnPage(resource.id, pageNum), tutor };
    const shown = text ? { x: 0, y: 0, width: 1, height: 1 } : region;
    const about = ['look', resource.sha256, JSON.stringify([picture, shown])];
    const fileName = `${inkedPagesOf(resource.id)}${pageNum}_look_${inkKey(about, ink)}.png`;
    const imagePath = join(this.paths.cropsDir, fileName);
    let made = readPagePng(imagePath);
    if (!made) {
      const png = text
        ? await this.laidOut.paint(
            this.lookAt(text, resource.id, pageNum, picture, tutor),
            await text.assets(),
          )
        : await this.enlarged(resource, pageNum, shown, overPage(ink));
      this.requireResource(resource.id);
      mkdirSync(this.paths.cropsDir, { recursive: true });
      writeFileAtomic(imagePath, png);
      made = readPagePng(imagePath);
      if (!made) throw new Error('The drawing could not be shown');
    }
    return { imagePath, width: made.width, height: made.height, region: shown };
  }

  private async enlarged(
    resource: Resource,
    pageNum: number,
    region: NormalizedBBox,
    over: DrawnOver,
  ): Promise<Buffer> {
    const bytes = await this.readCurrentFile(resource.id);
    const small = await this.pdfium.renderCropPng(bytes, pageNum, region, 72);
    const larger = LOOK_PIXELS / Math.max(small.width, small.height);
    const dpi = Math.max(72, Math.min(288, Math.floor(72 * larger)));
    return (await this.pdfium.renderCropPng(bytes, pageNum, region, dpi, over)).png;
  }

  /**
   * What the picture of a capture shows, for places in it: a part of a page, or a picture of a text.
   * Null when it has none, or when places in it say nothing, as in the picture of some words, and
   * `changed` when a picture of now would show more or less.
   */
  async lookOfCapture(crop: Crop): Promise<
    | {
        width: number;
        height: number;
        region: NormalizedBBox;
        on: { part: number; picture: number; at: number } | null;
      }
    | 'changed'
    | null
  > {
    const resource = this.db.getResource(crop.resourceId);
    const png = crop.imagePath && resource ? readPagePng(crop.imagePath) : null;
    if (!png || !resource) return null;
    const { width, height } = png;
    const all = { x: 0, y: 0, width: 1, height: 1 };
    if (crop.spot.in === 'page') {
      return { width, height, region: pictureBox({ ...crop, bbox: crop.spot.bbox }), on: null };
    }
    const { part, picture, start: at } = crop.spot;
    const text = await this.openText(resource);
    const ink = await this.inkOver(resource, crop);
    // How much of a text such a picture shows depends on what was drawn there by then.
    const now = await this.pictureFor(crop, resource);
    if (now.fileName !== basename(crop.imagePath!)) return 'changed';
    if (text?.file.parts[part]?.page && (picture === undefined || isOnWholePage(ink))) {
      return { width, height, region: all, on: null };
    }
    // With ink on the chapter around it, more than the picture is shown.
    if (picture === undefined || ink.layout) return null;
    return { width, height, region: all, on: { part, picture, at } };
  }

  /**
   * The picture of a capture: what its file is called, and how it is drawn. The name changes with
   * all that can be seen in it, which is the file, the place, the resolution and the ink of now. So
   * a picture is made once, and one with another name is out of date.
   */
  private async pictureFor(
    capture: Pick<Crop, 'captureKind' | 'pageNum' | 'spot' | 'dpi'>,
    resource: Resource,
  ): Promise<{ fileName: string; draw: () => Promise<Buffer> }> {
    const { captureKind, pageNum, spot, dpi } = capture;
    const { id, sha256 } = resource;
    const ink = await this.inkOver(resource, capture);
    let name: string;
    let draw: () => Promise<Buffer>;
    if (spot.in === 'text') {
      const { file, assets } = (await this.openText(resource))!;
      const place = [spot.part, spot.start, spot.end, spot.picture ?? ''].join();
      // A picture is drawn with nothing around it, or places in it would be off.
      const version = spot.picture === undefined ? LOOKS_VERSION : `${LOOKS_VERSION}-alone`;
      name = `text_${sha256Hex(Buffer.from([sha256, place, dpi, version].join(':'))).slice(0, 24)}`;
      draw = async () => this.laidOut.paint(lookOfPlace(file, spot, dpi, ink), await assets());
    } else {
      const bbox = pictureBox({ captureKind, bbox: spot.bbox });
      name = computeCropRenderCacheKey({
        pdfSha256: sha256,
        pageNum,
        bbox,
        dpi,
      });
      draw = async () => {
        const pdfBytes = await this.readWholeFile(resource).catch(() => null);
        if (!pdfBytes) throw userError('pdf_unreadable', {}, `Damaged: ${resource.filePath}`);
        return (await this.pdfium.renderCropPng(pdfBytes, pageNum, bbox, dpi, overPage(ink))).png;
      };
    }
    // The same file can be in another project, whose learner drew something else on it.
    if (hasInk(ink)) name = `${INKED_PASSAGE}${inkKey([id, name], ink)}`;
    return { fileName: `${name}.png`, draw };
  }

  /**
   * The PNG of a capture, with the ink of now. Call what it gives right before the row that names
   * the file, with nothing awaited in between: it writes the file, unless it is there, and gives its
   * path. Whatever nothing names can be erased at any time.
   */
  private async pictureOf(
    capture: Pick<Crop, 'captureKind' | 'pageNum' | 'spot' | 'dpi'>,
    resource: Resource,
  ): Promise<() => string> {
    const { fileName, draw } = await this.pictureFor(capture, resource);
    const imagePath = join(this.paths.cropsDir, fileName);
    const png = readCachedPng(imagePath) ?? (await draw());
    return () => {
      this.requireResource(resource.id);
      mkdirSync(this.paths.cropsDir, { recursive: true });
      if (!readCachedPng(imagePath)) writeFileAtomic(imagePath, png);
      return imagePath;
    };
  }

  /** Gives a saved capture the picture of now, unless it was deleted meanwhile. */
  private async renewPicture(crop: Crop, resource: Resource): Promise<void> {
    const savePicture = await this.pictureOf(crop, resource);
    if (this.db.getCrop(crop.id)) this.db.setCropImage(crop.id, savePicture());
  }

  /**
   * Makes the pictures of captures anew that show ink which is gone, or miss some. For
   * whoever is about to hand them to the tutor. Those that go as text have none, and get none.
   */
  async bringPicturesUpToDate(crops: readonly Crop[]): Promise<void> {
    for (const crop of crops) {
      const resource = crop.imagePath ? this.db.getResource(crop.resourceId) : null;
      if (!resource || !existsSync(resource.filePath)) continue;
      const now = await this.pictureFor(crop, resource).catch(() => null);
      if (!now || now.fileName === basename(crop.imagePath!)) continue;
      await this.renewPicture(crop, resource).catch(() => {});
    }
  }

  /**
   * Adds a saved highlight to a chat, with a picture when it needs one. If its file is gone, it
   * goes with what was saved. `picture` is a choice made before.
   */
  async attachCapture(
    crop: Crop,
    threadId: string,
    { attachPng, picture: chosen }: { attachPng?: boolean; picture?: boolean } = {},
  ): Promise<void> {
    const resource = this.db.getResource(crop.resourceId);
    const picture =
      chosen ?? (resource !== null && (await this.needsPicture(resource, { ...crop, attachPng })));
    if (picture && resource && existsSync(resource.filePath)) {
      await this.renewPicture(crop, resource).catch(() => {});
    }
    this.db.attachCropToThread(crop.id, threadId, { picture });
  }

  /** Makes the picture of a highlight saved as text alone. */
  async addPicture(crop: Crop): Promise<void> {
    const resource = this.db.getResource(crop.resourceId);
    if (crop.imagePath && (!resource || !existsSync(resource.filePath))) return;
    if (!resource) {
      throw userError('resource_not_found', {}, `Resource not found: ${crop.resourceId}`);
    }
    if (!existsSync(resource.filePath)) {
      throw userError(
        'pdf_file_missing',
        { path: resource.filePath },
        `Resource PDF file is missing on disk: ${resource.filePath}`,
      );
    }
    await this.renewPicture(crop, resource);
  }

  /**
   * Returns a compact local PDF manifest (never full books).
   * For scanned or TOC-less PDFs, renders and caches downscaled PNGs of the first pages.
   */
  async getResourceManifest(
    resourceId: string,
    options?: { maxFallbackPages?: number; dpi?: number },
  ): Promise<PdfManifest> {
    const resource = this.db.getResource(resourceId);
    if (!resource) {
      throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
    }
    const maxFallbackPages = Math.max(1, Math.min(5, options?.maxFallbackPages ?? 3));
    const dpi = Math.max(72, Math.min(216, options?.dpi ?? 108));

    const storedExcerpts = this.db
      .getSamplePageTexts(resource.id, 3)
      .map((page) => ({
        pageNum: page.pageNum,
        excerpt: page.content.replace(/\s+/g, ' ').trim().slice(0, 600),
      }))
      .filter((item) => item.excerpt.length > 0);

    const needsVisionFallback =
      resource.isScanned || (resource.toc.length === 0 && !hasOwnText(resource.kind));
    const fallbackPages: PdfManifestFallbackPage[] = [];

    if (needsVisionFallback && existsSync(resource.filePath) && resource.pageCount > 0) {
      const count = Math.min(resource.pageCount, maxFallbackPages);
      mkdirSync(this.paths.cropsDir, { recursive: true });
      for (let pageNum = 1; pageNum <= count; pageNum++) {
        // A text cannot be drawn without the desktop app. It has its contents all the same.
        const rendered = await this.cachedPagePng(resource, pageNum, dpi).catch((err: unknown) => {
          if (hasOwnText(resource.kind)) return null;
          throw err;
        });
        if (!rendered) break;
        fallbackPages.push({
          pageNum,
          dpi,
          imagePath: rendered.imagePath,
          width: rendered.width,
          height: rendered.height,
        });
      }
    }

    return {
      resourceId: resource.id,
      title: resource.title,
      kind: resource.kind,
      pageCount: resource.pageCount,
      toc: resource.toc,
      isScanned: resource.isScanned,
      scriptDirection: resource.scriptDirection,
      captureProfile: resource.captureProfile,
      sampleExcerpts: storedExcerpts,
      fallbackPages,
    };
  }

  private async cachedPagePng(
    resource: Resource,
    pageNum: number,
    dpi: number,
    ink: InkOn = NO_INK,
    marks: readonly TextPlace[] = [],
  ): Promise<PagePng> {
    const about = [resource.sha256, ...(marks.length > 0 ? [JSON.stringify(marks)] : [])];
    const fileName =
      hasInk(ink) || marks.length > 0
        ? `${inkedPagesOf(resource.id)}${pageNum}_${dpi}_${inkKey(about, ink)}.png`
        : `${pagePicturesOf(resource.sha256)}${pageNum}_${dpi}.png`;
    const imagePath = join(this.paths.cropsDir, fileName);
    const cached = readPagePng(imagePath);
    if (cached) return cached;
    // One at a time: the projects screen asks for many covers, and each PDF is held in memory whole.
    const drawing = this.lastPageDrawn.then(async () => {
      // Asked for twice, it is drawn once.
      const drawn = readPagePng(imagePath);
      if (drawn) return drawn;
      const png = await this.drawPage(resource, pageNum, dpi, ink, marks);
      this.requireResource(resource.id);
      writeFileAtomic(imagePath, png);
      const made = readPagePng(imagePath);
      if (!made) throw new Error(`Page ${pageNum} could not be drawn`);
      return made;
    });
    this.lastPageDrawn = drawing.then(
      () => undefined,
      () => undefined,
    );
    return drawing;
  }

  private async drawPage(
    resource: Resource,
    pageNum: number,
    dpi: number,
    ink: InkOn,
    marks: readonly TextPlace[],
  ): Promise<Buffer> {
    const text = await this.openText(resource);
    if (!text) {
      // Read only for a page not drawn before: a book can be hundreds of megabytes.
      const bytes = await this.readCurrentFile(resource.id);
      return (await this.pdfium.renderPagePng(bytes, pageNum, dpi, overPage(ink))).png;
    }
    const part = text.file.extentOf(pageNum)?.part;
    const onPart = marks.flatMap((mark): Stretch[] =>
      mark.part === part ? [[mark.start, mark.end]] : [],
    );
    const look = lookOfPage(text.file, pageNum, dpi, ink, onPart);
    if (look) return this.laidOut.paint(look, await text.assets());
    const { pageCount } = resource;
    throw userError(
      'page_out_of_range',
      { pageNum, pageCount },
      `Page ${pageNum} out of range (1..${pageCount})`,
    );
  }

  async readPageText(
    resourceId: string,
    pageNum: number,
  ): Promise<{ text: string; pageCount: number }> {
    const resource = this.db.getResource(resourceId);
    if (!resource) {
      throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
    }
    if (pageNum < 1 || pageNum > resource.pageCount) {
      throw userError(
        'page_out_of_range',
        { pageNum, pageCount: resource.pageCount },
        `Page ${pageNum} out of range (1..${resource.pageCount})`,
      );
    }
    const text = await this.pageTexts(resourceId)(pageNum);
    return { text, pageCount: resource.pageCount };
  }

  /**
   * Reads the text of one page after another, as the tutor gets it: Markdown, for a file with a text
   * of its own. A PDF, which can be hundreds of megabytes, is only opened for pages nobody read yet,
   * and then once for several.
   */
  pageTexts(resourceId: string): (pageNum: number) => Promise<string> {
    const justRead = new Map<number, string>();
    let pdfBytes: Buffer | null = null;
    let isKept = false;
    const resource = this.db.getResource(resourceId);
    if (resource && hasOwnText(resource.kind)) {
      return async (pageNum) => (await this.openText(resource))!.file.markdownOf(pageNum);
    }
    return async (pageNum) => {
      const known = justRead.get(pageNum) ?? this.db.getPageText(resourceId, pageNum);
      if (known !== null) return known;
      if (this.db.isPageTextRead(resourceId, pageNum)) return '';
      if (!pdfBytes) {
        pdfBytes = await this.readCurrentFile(resourceId);
        // What is read of a damaged file would stay in search.
        isKept = sha256Hex(pdfBytes) === this.db.getResource(resourceId)?.sha256;
      }
      const pages = await this.pdfium.readPageTexts(
        pdfBytes,
        pageNum,
        PAGES_PER_STEP,
        STEP_READING_MS,
      );
      const isThere = this.db.getResource(resourceId) !== null;
      for (const { pageNum: read, text } of pages) {
        justRead.set(read, text);
        if (isKept && isThere && text.trim()) this.db.upsertPageText(resourceId, read, text);
      }
      return justRead.get(pageNum) ?? '';
    };
  }

  /**
   * The text of some pages for a plugin, null for one that is not there. One that is still to be
   * read from its picture says so: asking for it is no reason to read it.
   */
  async textsOfPages(
    resourceId: string,
    pageNums: readonly number[],
  ): Promise<Array<PageText | null>> {
    const resource = this.db.getResource(resourceId);
    if (!resource) {
      throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
    }
    const hasOwn = hasOwnText(resource.kind);
    // One that is missing on the disk now says that, in place of looking like an empty one.
    if (hasOwn && !(await this.openText(resource))) await this.readCurrentFile(resourceId);
    const textOf = this.pageTexts(resourceId);
    const pages: Array<PageText | null> = [];
    for (const pageNum of pageNums) {
      if (pageNum > resource.pageCount) {
        pages.push(null);
        continue;
      }
      const text = await textOf(pageNum);
      const from = this.db.pageTextFrom(resourceId, pageNum, text);
      pages.push({ text, textFrom: hasOwn ? (text.trim() ? 'file' : 'none') : from });
    }
    return pages;
  }

  /** Which of these pages have nothing on them. */
  async blankPages(resourceId: string, pageNums: readonly number[]): Promise<number[]> {
    if (pageNums.length === 0) return [];
    const resource = this.db.getResource(resourceId);
    const text = resource && (await this.openText(resource));
    if (text) return pageNums.filter((pageNum) => !text.file.markdownOf(pageNum));
    return this.pdfium.findBlankPages(await this.readCurrentFile(resourceId), pageNums);
  }

  /** Where something the tutor names is on its page, like the reader shows it. */
  async findMark(
    resourceId: string,
    mark: TutorMarkInput,
    options: { takesFirst?: boolean } = {},
  ): Promise<PlaceToMark> {
    const resource = this.db.getResource(resourceId);
    if (!resource) {
      throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
    }
    const [place] = await this.placesToMark(resource, [mark], options);
    return place!;
  }

  /** What is wrong with each of the passages that a plugin's tool was given, null for none. */
  async checkPassages(
    resourceId: string,
    marks: readonly TutorMarkInput[],
  ): Promise<Array<string | null>> {
    const resource = this.db.getResource(resourceId);
    if (!resource) {
      throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
    }
    const problems = await this.whyNotFound(resource, marks);
    return problems.map((problem) => problem && whatIsWrong(problem));
  }

  /** Where a search finds something on a page. */
  async findSearchMatches(resourceId: string, pageNum: number, query: string): Promise<Spot[]> {
    const resource = this.db.getResource(resourceId);
    const text = resource && (await this.openText(resource));
    if (text) return text.file.matchesOn(pageNum, query).map((place) => ({ in: 'text', ...place }));
    const bytes = await this.readCurrentFile(resourceId);
    const { chars } = seenIn(this.db, resourceId);
    const boxes = await this.pdfium.findSearchMatches(bytes, pageNum, query, chars);
    return boxes.map((box) => ({ in: 'page', bbox: box, boxes: [box] }));
  }

  /** The words in a part of a page, as they can be seen there. */
  private async textInArea(
    resourceId: string,
    pdfBytes: Uint8Array,
    pageNum: number,
    area: NormalizedBBox,
  ): Promise<string> {
    return seenIn(this.db, resourceId).text(pageNum, area, () =>
      this.pdfium.extractBoundedText(pdfBytes, pageNum, area),
    );
  }

  private async readCurrentFile(resourceId: string): Promise<Buffer> {
    const resource = this.db.getResource(resourceId);
    if (!resource) {
      throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
    }
    if (!existsSync(resource.filePath)) {
      throw userError(
        'pdf_file_missing',
        { path: resource.filePath },
        `Resource PDF file is missing on disk: ${resource.filePath}`,
      );
    }
    return readFile(resource.filePath);
  }

  /**
   * A page as the file has it, for covers and small pictures. `withInk`: with what the learner drew on
   * it. `tutor`: with what the tutor did.
   */
  async renderCachedPagePng(
    resourceId: string,
    pageNum: number,
    dpi = 108,
    {
      withInk = false,
      withMarks = false,
      tutor = [],
    }: {
      withInk?: boolean;
      /** The learner's highlights, in a text: on a PDF the window can lay them over the picture. */
      withMarks?: boolean;
      tutor?: InkOn['tutor'];
    } = {},
  ): Promise<PagePng> {
    const resource = this.db.getResource(resourceId);
    if (!resource) {
      throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
    }
    if (!existsSync(resource.filePath)) {
      throw userError(
        'pdf_file_missing',
        { path: resource.filePath },
        `Resource PDF file is missing on disk: ${resource.filePath}`,
      );
    }
    const safeDpi = Math.max(72, Math.min(216, Math.round(dpi)));
    const ink = withInk ? this.inkOnPage(resourceId, pageNum) : NO_INK;
    const marks = withMarks ? this.marksOnPage(resource) : [];
    return this.cachedPagePng(resource, pageNum, safeDpi, { ...ink, tutor }, marks);
  }

  /** Where the learner highlighted words of a text, for the pages of the part that each is in. */
  private marksOnPage({ id, projectId, kind }: Resource): TextPlace[] {
    if (!hasOwnText(kind)) return [];
    return this.db
      .listCrops({ projectId, resourceId: id })
      .flatMap(({ spot }) => (spot.in === 'text' && spot.picture === undefined ? [spot] : []));
  }

  /**
   * A page as a picture for the tutor, with what the learner drew on it, and what it drew itself and
   * is still there. A photographed or noisy page is megabytes as PNG, so that a chapter of them would
   * not fit in one request to a provider: it goes as JPEG.
   */
  async renderPagePicture(
    resourceId: string,
    pageNum: number,
    dpi: number,
  ): Promise<{
    imagePath: string;
    mimeType: ImageMimeType;
    bytes: number;
    width: number;
    height: number;
  }> {
    const tutor = linesOnPapers(this.db.tutorDrawings.keptOn(resourceId, pageNum));
    const draw = (sharpness: number) =>
      this.renderCachedPagePng(resourceId, pageNum, sharpness, { withInk: true, tutor });
    let page = await draw(dpi);
    const longest = Math.max(page.width, page.height);
    if (longest > LONGEST_LOOK) page = await draw(Math.floor((dpi * LONGEST_LOOK) / longest));
    const { png, imagePath, width, height } = page;
    if (png.byteLength <= MAX_PAGE_PNG_BYTES) {
      return { imagePath, mimeType: 'image/png', bytes: png.byteLength, width, height };
    }
    const jpegPath = imagePath.replace(/\.png$/, '.jpg');
    if (!existsSync(jpegPath)) writeFileAtomic(jpegPath, pngToJpeg(png, PAGE_JPEG_QUALITY));
    const bytes = statSync(jpegPath).size;
    return { imagePath: jpegPath, mimeType: 'image/jpeg', bytes, width, height };
  }

  saveDrawing(input: SaveDrawingInput): Drawing {
    const project = this.db.getProject(input.projectId);
    if (!project) {
      throw userError('project_not_found', {}, `Project not found: ${input.projectId}`);
    }
    const cleaned = input.fileBase64.replace(/^data:[^;]+;base64,/, '');
    const bytes = Buffer.from(cleaned, 'base64');
    if (bytes.byteLength === 0) {
      throw userError('drawing_empty', {}, 'Drawing image payload is empty');
    }
    if (bytes.byteLength > MAX_DRAWING_BYTES) {
      throw userError(
        'drawing_too_large',
        { maxMb: MAX_DRAWING_BYTES / (1024 * 1024) },
        `Drawing exceeds maximum size of ${MAX_DRAWING_BYTES} bytes`,
      );
    }

    const digest = sha256Hex(bytes);
    const ext = MIME_TO_EXT[input.mimeType];
    mkdirSync(this.paths.drawingsDir, { recursive: true });
    const imagePath = join(this.paths.drawingsDir, `${digest}.${ext}`);
    ensureFileContent(imagePath, bytes);

    return this.db.insertDrawing({
      projectId: input.projectId,
      kind: input.kind,
      mimeType: input.mimeType,
      imagePath,
      width: input.width ?? null,
      height: input.height ?? null,
    });
  }

  /**
   * A part of a page as a picture that stands for itself, so that it stays when the file goes. The
   * same part gives the same one: a question that is saved again would be another one otherwise.
   */
  keepPicture({ projectId, imagePath }: Crop): Drawing {
    const png = readFileSync(imagePath!);
    const keptAt = join(this.paths.drawingsDir, `${sha256Hex(png)}.png`);
    return (
      this.db.drawingAt(projectId, keptAt) ??
      this.saveDrawing({
        projectId,
        kind: 'attachment',
        mimeType: 'image/png',
        fileBase64: png.toString('base64'),
        ...pngSize(imagePath!),
      })
    );
  }

  /**
   * Unlinks content-addressed drawing files that are no longer referenced by any `drawings` row.
   * Only files strictly inside `drawingsDir` are touched. One that cannot be erased does not keep
   * the others: their rows are gone, so nobody would come back for them.
   */
  removeUnreferencedDrawingFiles(imagePaths: string[]): void {
    for (const imagePath of imagePaths) {
      if (isInside(this.paths.drawingsDir, imagePath)) this.eraseOrHold(imagePath);
    }
  }
}
