import { randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type ServerMessageCode,
  type WebPageProblem,
  type WebPageReply,
  WebPageReplySchema,
  type WebPageRequest,
  type WebPageResult,
} from '@fairuz/contracts';
import { removeLeftover } from '../managed-files.ts';
import { type ParentChannel, shellChannel } from '../shell-channel.ts';
import { userError } from '../user-error.ts';
import type { SeenPage } from './web-page.ts';

/** Opens an address, and leaves what it finds there in the job's folder. */
export type WebPageOpener = (
  job: Pick<WebPageRequest, 'folder' | 'address'>,
) => Promise<WebPageResult>;

/** The desktop shell's browser. Undefined when the server runs on its own: only Electron has one. */
export function desktopWebPageOpener(
  parent: ParentChannel<WebPageRequest> = process,
): WebPageOpener | undefined {
  const ask = shellChannel<WebPageRequest, WebPageReply>(parent, WebPageReplySchema);
  if (!ask) return undefined;
  return async (job) => {
    const reply = await ask((id) => ({ kind: 'web_page.request', id, ...job }));
    if (!reply) throw new Error('The desktop app closed while opening a web page');
    return reply.result;
  };
}

/** A link leads to a page, or straight to a file. */
export type FoundOnWeb =
  | { kind: 'page'; page: SeenPage }
  | { kind: 'file'; address: string; fileName: string; type: string; bytes: Buffer };

const PROBLEMS = {
  unreachable: 'page_unreachable',
  refused: 'page_refused',
  missing: 'page_missing',
} as const satisfies Record<WebPageProblem, ServerMessageCode>;

/** What is at a web address, as a visitor who is not signed in finds it. */
export async function openOnWeb(
  address: string,
  opener: WebPageOpener | undefined,
  workDir: string,
): Promise<FoundOnWeb> {
  if (!opener) throw userError('page_unreachable', {}, 'No desktop app to open web pages with');
  const folder = join(workDir, randomUUID());
  await mkdir(folder, { recursive: true });
  try {
    const result = await opener({ folder, address });
    if (result.kind === 'failed') {
      throw userError(PROBLEMS[result.problem], {}, `${address}: ${result.reason}`);
    }
    if (result.kind === 'file') {
      const { fileName, type } = result;
      const bytes = await readFile(join(folder, result.name));
      return { kind: 'file', address: result.address, fileName, type, bytes };
    }
    const pictures: SeenPage['pictures'] = new Map(
      await Promise.all(
        Object.entries(result.pictures).map(
          async ([from, { name, type }]) =>
            [from, { bytes: await readFile(join(folder, name)), type }] as const,
        ),
      ),
    );
    const html = await readFile(join(folder, result.html), 'utf8');
    const { title } = result;
    return {
      kind: 'page',
      page: { address: result.address, title, html, pictures, savedAt: new Date() },
    };
  } finally {
    await removeLeftover(folder);
  }
}

/** The address without what only tells the site how a visitor came there, or where they were in it. */
export function plainAddress(address: string): string {
  const url = new URL(address);
  // Some sites say which page it is after the `#`.
  if (!/^#[!/]/.test(url.hash)) url.hash = '';
  for (const name of Array.from(url.searchParams.keys())) {
    if (/^(?:utm_|mtm_|pk_|(?:fb|g|ms|dc)clid$|igsh|mc_[ce]id$)/.test(name)) {
      url.searchParams.delete(name);
    }
  }
  return url.href;
}
