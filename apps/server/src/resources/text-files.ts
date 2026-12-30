import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  hasOwnText,
  READING_PATH,
  type ReadingPart,
  type ReadingText,
  type Resource,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import { readEpubAssets } from '../documents/epub.ts';
import { MATH_FONT_FILE } from '../documents/laid-out.ts';
import { cleanAgain, withoutWindowHeights } from '../documents/reading-text.ts';
import { picturesOf, readSavedPage } from '../documents/saved-page.ts';
import { type Asset, MATH_FONT_PATH, type SourceDocument } from '../documents/source-document.ts';
import { unpackText } from '../texts/saved-text.ts';
import { TextFile } from '../texts/text-file.ts';

/** Books held in memory, with their pictures. */
const MOST_OPEN = 3;
const FORGET_AFTER_MS = 10 * 60_000;

export interface OpenText {
  sha256: string;
  file: TextFile;
  /** Pictures, styles and fonts, unzipped when the first of them is asked for. */
  assets: () => Promise<SourceDocument['assets']>;
}

/** The texts of files that are not PDFs, opened when they are asked for. */
export class TextFiles {
  private readonly db: FairuzDatabase;
  /** The last one used comes last. */
  private readonly opened = new Map<string, Promise<OpenText | null>>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private secret = '';

  constructor(db: FairuzDatabase) {
    this.db = db;
  }

  /** What only this run of the server knows: addresses made from it open nothing in another. */
  useSecret(secret: string): void {
    this.secret = secret;
  }

  /** What the window shows; null for a PDF, and for a file that cannot be read any more. */
  async read(resourceId: string): Promise<ReadingText | null> {
    const open = await this.open(resourceId);
    const root = `${READING_PATH}${encodeURIComponent(resourceId)}/${this.keyOf(resourceId)}/`;
    return open?.file.forWindow(root) ?? null;
  }

  async open(resourceId: string): Promise<OpenText | null> {
    const resource = this.db.getResource(resourceId);
    if (!resource || !hasOwnText(resource.kind)) return null;
    const known = this.opened.get(resourceId);
    const reading =
      known && (await known)?.sha256 === resource.sha256
        ? known
        : this.readSaved(resource).catch((err: unknown) => {
            console.warn('[fairuz] could not open the text of a file:', err);
            return null;
          });
    this.opened.delete(resourceId);
    this.opened.set(resourceId, reading);
    for (const id of this.opened.keys()) {
      if (this.opened.size > MOST_OPEN) this.forget(id);
    }
    clearTimeout(this.timers.get(resourceId));
    this.timers.set(resourceId, setTimeout(() => this.forget(resourceId), FORGET_AFTER_MS).unref());
    const open = await reading;
    if (!open) this.forget(resourceId);
    return open;
  }

  /** What is at an address below `READING_PATH`; null when the address is not one of ours. */
  async serve(pathname: string): Promise<{ type: string; bytes: Uint8Array } | null> {
    const [resourceId = '', key = '', folder, ...rest] = pathname
      .slice(READING_PATH.length)
      .split('/')
      .map((name) => {
        try {
          return decodeURIComponent(name);
        } catch {
          return '';
        }
      });
    if (!this.isKeyOf(resourceId, key)) return null;
    const open = await this.open(resourceId);
    if (!open) return null;
    const path = rest.join('/');
    if (folder === 'parts') {
      const part = open.file.parts[Number(path)];
      if (!part) return null;
      const content: ReadingPart = {
        path: part.path,
        root: part.root,
        ...cleanAgain(part),
        page: part.page,
        isTable: part.isTable,
      };
      return {
        type: 'application/json; charset=utf-8',
        bytes: Buffer.from(JSON.stringify(content)),
      };
    }
    if (folder !== 'files') return null;
    if (path === MATH_FONT_PATH) return { type: 'font/woff2', bytes: await readMathFont() };
    const asset = (await open.assets()).get(path);
    if (!asset?.type.startsWith('text/css')) return asset ?? null;
    const css = withoutWindowHeights(Buffer.from(asset.bytes).toString('utf8'));
    return { type: asset.type, bytes: Buffer.from(css) };
  }

  close(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.opened.clear();
  }

  private forget(resourceId: string): void {
    this.opened.delete(resourceId);
    clearTimeout(this.timers.get(resourceId));
    this.timers.delete(resourceId);
  }

  private async readSaved(resource: Resource): Promise<OpenText | null> {
    const saved = this.db.getSavedText(resource.id);
    if (!saved) return null;
    const text = await unpackText(await readFile(saved.textPath));
    if (!saved.pageStarts.every(({ part }) => part < text.parts.length)) {
      throw new Error('Its pages are of another text');
    }
    let assets: ReturnType<OpenText['assets']> | null = null;
    return {
      sha256: resource.sha256,
      file: new TextFile(text, saved.pageStarts),
      assets: () =>
        (assets ??= this.assetsOf(resource).catch((err: unknown) => {
          // The file can be there again the next time.
          assets = null;
          throw err;
        })),
    };
  }

  /** Pictures, styles and fonts come from the file itself. */
  private async assetsOf({ kind, filePath }: Resource): Promise<Map<string, Asset>> {
    if (kind === 'epub') return readEpubAssets(await readFile(filePath));
    return kind === 'web' ? picturesOf(readSavedPage(await readFile(filePath))) : new Map();
  }

  private keyOf(resourceId: string): string {
    return createHmac('sha256', this.secret).update(`reading:${resourceId}`).digest('hex');
  }

  private isKeyOf(resourceId: string, key: string): boolean {
    const [given, right] = [Buffer.from(key), Buffer.from(this.keyOf(resourceId))];
    return this.secret !== '' && given.length === right.length && timingSafeEqual(given, right);
  }
}

let mathFont: Promise<Buffer> | null = null;
const readMathFont = (): Promise<Buffer> => (mathFont ??= readFile(MATH_FONT_FILE));
