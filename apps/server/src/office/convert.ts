import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ZipFiles } from '../documents/zip-files.ts';
import { removeLeftover } from '../managed-files.ts';
import { buildLoginPathEnv } from '../providers/cli-env.ts';
import { userError } from '../user-error.ts';
import type { OfficeApp } from './office-app.ts';
import { runProgram } from './run-program.ts';

/** Most files take a few seconds; slides full of effects took 45 (as of 2026-12-22). */
const CONVERTING_MS = 10 * 60_000;

/** Nobody listens there: whatever a file wants from the internet is refused at once. */
const NOWHERE = { host: '127.0.0.1', port: 9 };

/**
 * LibreOffice's settings, new for each file: the learner's own are neither read nor changed. The
 * file may be anyone's, so nothing in it runs, and nothing outside it is read.
 */
const SETTINGS: Record<string, Record<string, boolean | number | string>> = {
  'Office.Common/Security/Scripting': {
    DisableMacrosExecution: true,
    DisableActiveContent: true,
    MacroSecurityLevel: 3,
    BlockUntrustedRefererLinks: true,
  },
  'Office.Java/VirtualMachine': { Enable: false },
  'Office.Writer/Content/Update': { Link: 0 },
  'Office.Calc/Content/Update': { Link: 1 },
  'Inet/Settings': {
    ooInetProxyType: 2,
    ooInetHTTPProxyName: NOWHERE.host,
    ooInetHTTPProxyPort: NOWHERE.port,
    ooInetHTTPSProxyName: NOWHERE.host,
    ooInetHTTPSProxyPort: NOWHERE.port,
  },
  // Slides without a title are then called "Slide 3" whatever the computer's language.
  'Setup/L10N': { ooLocale: 'en-US' },
  // A slide a page, in step with the slides in the file.
  'Office.Common/Filter/PDF/Export': { ExportHiddenSlides: true, ExportBookmarks: true },
};

const typeOf = (value: boolean | number | string): string =>
  typeof value === 'boolean' ? 'boolean' : typeof value === 'number' ? 'int' : 'string';

function settingsFile(): string {
  const items = Object.entries(SETTINGS).flatMap(([path, values]) =>
    Object.entries(values).map(
      ([name, value]) =>
        `<item oor:path="/org.openoffice.${path}"><prop oor:name="${name}" oor:op="fuse" oor:type="xs:${typeOf(value)}"><value>${value}</value></prop></item>`,
    ),
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
${items.join('\n')}
</oor:items>`;
}

/** The list of what is in a file of LibreOffice, a line for each. */
const MOST_MANIFEST_BYTES = 10 * 1024 * 1024;
const COMPOUND_FILE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0]);

/** Office locks a file by putting it, scrambled, inside one of its old format; others list what is. */
export async function isLocked(bytes: Buffer, ending: string): Promise<boolean> {
  if (bytes.subarray(0, 4).equals(COMPOUND_FILE)) {
    return bytes.includes(Buffer.from('EncryptedPackage', 'utf16le'));
  }
  if (!/^\.od[tps]$/.test(ending)) return false;
  try {
    const zip = new ZipFiles(bytes, { mostBytes: MOST_MANIFEST_BYTES, mostFiles: 20_000 });
    const list = await zip.read('META-INF/manifest.xml');
    return list?.includes('encryption-data') ?? false;
  } catch {
    return false;
  }
}

/** Turns files of office programs into other formats, one at a time. */
export class OfficeConverter {
  private readonly app: OfficeApp;
  private readonly dir: string;
  private last: Promise<unknown> = Promise.resolve();
  private readonly closing = new AbortController();

  constructor(app: OfficeApp, dir: string) {
    this.app = app;
    this.dir = dir;
  }

  /** Stops what is running: LibreOffice would go on for minutes after Fairuz is gone. */
  async close(): Promise<void> {
    this.closing.abort(new Error('Fairuz is closing'));
    await this.last;
  }

  get isClosed(): boolean {
    return this.closing.signal.aborted;
  }

  async convert(bytes: Buffer, ending: string, to: 'pdf' | 'pptx' | 'xlsx'): Promise<Buffer> {
    const program = await this.app.program();
    if (await isLocked(bytes, ending))
      throw userError('file_locked', {}, 'The file has a password');
    const work = this.last.then(() => this.run(program, bytes, ending, to));
    this.last = work.catch(() => {});
    return work;
  }

  private async run(
    program: string,
    bytes: Buffer,
    ending: string,
    to: 'pdf' | 'pptx' | 'xlsx',
  ): Promise<Buffer> {
    const folder = join(this.dir, randomUUID());
    const [profile, made] = [join(folder, 'profile'), join(folder, 'made')];
    try {
      await mkdir(join(profile, 'user'), { recursive: true });
      await mkdir(made);
      await writeFile(join(profile, 'user', 'registrymodifications.xcu'), settingsFile());
      const file = join(folder, `file${ending}`);
      await writeFile(file, bytes);
      const args = [
        `-env:UserInstallation=${pathToFileURL(profile).href}`,
        '--headless',
        '--norestore',
        '--nolockcheck',
        '--convert-to',
        to,
        '--outdir',
        made,
        file,
      ];
      let output: string;
      try {
        output = await runProgram(program, args, {
          timeoutMs: CONVERTING_MS,
          signal: this.closing.signal,
          cwd: folder,
          env: { ...buildLoginPathEnv(), TMPDIR: folder, TEMP: folder, TMP: folder },
        });
      } catch (err) {
        throw userError('pages_not_made', {}, String(err));
      }
      const result = join(made, `file.${to}`);
      // It ends well even when it could not open the file.
      if (!existsSync(result)) throw userError('file_unreadable', {}, `Not converted: ${output}`);
      return await readFile(result);
    } finally {
      await removeLeftover(folder);
    }
  }
}
