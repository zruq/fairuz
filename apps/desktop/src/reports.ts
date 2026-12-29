import { readFileSync } from 'node:fs';
import { arch, release, version } from 'node:os';
import {
  type Crash,
  hasSomething,
  REPORT_MAX,
  type ReportFacts,
  ReportSchema,
  REPORTS_URL,
} from '@fairuz/contracts';
import type { NativeImage, WebContents } from 'electron';
import type { AppLog } from './app-log.ts';
import type { Packaging } from './install-update.ts';

const SEND_TIMEOUT_MS = 30_000;
/** Wide enough to read what is on it. */
const PICTURE_WIDTH = 1600;
const PICTURE_QUALITY = 80;
const PICTURE_TIMEOUT_MS = 1_000;

const PACKAGE_NAMES: Record<Packaging['kind'], string> = {
  nsis: 'installer',
  mac: '.dmg',
  appimage: 'AppImage',
  deb: '.deb',
};

/** `Ubuntu 24.04.3 LTS`, as the system calls itself. */
export function systemName(platform: NodeJS.Platform = process.platform): string {
  if (platform === 'darwin') return `macOS ${process.getSystemVersion()}`;
  if (platform === 'win32') return `${version()} (${release()})`;
  try {
    const name = /^PRETTY_NAME="?([^"\n]+)"?$/mu.exec(readFileSync('/etc/os-release', 'utf8'))?.[1];
    if (name) return name;
  } catch {
    // Not every Linux has one.
  }
  return `${platform} ${release()}`;
}

/** Hands a report to where it is passed on, and says whether it got there. */
export async function sendReport(
  given: unknown,
  { fetch, url = REPORTS_URL }: { fetch: typeof globalThis.fetch; url?: string },
): Promise<boolean> {
  const { data } = ReportSchema.safeParse(given);
  if (!data || !hasSomething(data)) return false;
  try {
    const answer = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
      // Nothing that could tell who it is from.
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    return answer.ok;
  } catch {
    return false;
  }
}

type Page = Pick<WebContents, 'capturePage'>;

interface ReportsOptions {
  log: AppLog;
  appVersion: string;
  packaging: Packaging | null;
  isFromStore: boolean;
  fetch: typeof globalThis.fetch;
  url?: string | undefined;
}

/** What the window of a report asks the shell for. */
export class Reports {
  readonly #options: ReportsOptions;
  #crash: Crash | null = null;

  constructor(options: ReportsOptions) {
    this.#options = options;
  }

  get crash(): Crash | null {
    return this.#crash;
  }

  crashed(what: Crash): void {
    this.#crash = what;
  }

  dismissCrash(): void {
    this.#crash = null;
  }

  facts(said?: string): ReportFacts {
    const { log, appVersion, packaging, isFromStore } = this.#options;
    const installed = packaging ? PACKAGE_NAMES[packaging.kind] : 'not installed';
    const from = isFromStore ? 'Microsoft Store' : installed;
    return {
      about: `Fairuz ${appVersion}, ${from}\n${systemName()}, ${arch()}`,
      log: log.tail(),
      said: said ? log.text.plain(said.slice(0, 2_000)) : '',
    };
  }

  async picture(page: Page): Promise<string | null> {
    try {
      // Of a window that nobody can see there may never be one.
      const image = await Promise.race([
        page.capturePage(),
        new Promise<null>((resolve) => setTimeout(resolve, PICTURE_TIMEOUT_MS, null).unref()),
      ]);
      if (!image || image.isEmpty()) return null;
      const jpeg = narrowed(image).toJPEG(PICTURE_QUALITY).toString('base64');
      return jpeg.length > REPORT_MAX.picture ? null : jpeg;
    } catch {
      return null;
    }
  }

  send(report: unknown): Promise<boolean> {
    const { fetch, url } = this.#options;
    return sendReport(report, url === undefined ? { fetch } : { fetch, url });
  }
}

const narrowed = (image: NativeImage): NativeImage =>
  image.getSize().width > PICTURE_WIDTH ? image.resize({ width: PICTURE_WIDTH }) : image;
