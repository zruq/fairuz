import { hasSomething, type Report, REPORT_MAX, ReportSchema } from '@fairuz/contracts/report';

interface Limit {
  limit: (options: { key: string }) => Promise<{ success: boolean }>;
}

interface Email {
  from: { email: string; name: string };
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  attachments?: {
    content: Uint8Array;
    filename: string;
    type: string;
    disposition: 'attachment';
  }[];
}

export interface Env {
  EMAIL: { send: (email: Email) => Promise<unknown> };
  /** A secret: the private inbox that reports go to. */
  REPORT_TO: string;
  ONE: Limit;
  ALL: Limit;
}

const FROM = { email: 'reports@fairuz.app', name: 'Fairuz' };
const MAX_BYTES = REPORT_MAX.picture + 4 * (REPORT_MAX.text + REPORT_MAX.details) + 1_000;

const TOO_MANY = 'Too many. Try again later.';

const say = (status: number, text: string) => new Response(`${text}\n`, { status });

/**
 * Passes a report on as an email and stores nothing: no database, no log, and what it was sent
 * from only counts for the limits. It answers whether the report is on its way, and nothing else.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== 'POST') return say(405, 'Fairuz sends reports here.');
    // Fairuz sends no origin. A page in a browser always does, and has no business here.
    if (request.headers.has('origin')) return say(403, 'Only from Fairuz.');
    if (request.headers.get('content-type') !== 'application/json') return say(415, 'Only JSON.');
    const length = Number(request.headers.get('content-length') ?? Number.NaN);
    if (!(length <= MAX_BYTES)) return say(413, 'Too large.');

    const from = placeOf(request.headers.get('cf-connecting-ip') ?? 'unknown');
    if (!(await env.ONE.limit({ key: from })).success) return say(429, TOO_MANY);

    const { data } = ReportSchema.safeParse(await request.json().catch(() => null));
    if (!data || !hasSomething(data)) return say(400, 'Not a report.');
    if (data.picture && !isJpeg(data.picture)) return say(400, 'Not a picture.');
    // Only for what would be sent, so that junk cannot keep others out.
    if (!(await env.ALL.limit({ key: 'all' })).success) return say(429, TOO_MANY);
    try {
      await env.EMAIL.send(emailOf(data, env.REPORT_TO));
    } catch (err) {
      // Only to be seen while somebody watches (`wrangler tail`), and without the report.
      console.error('not sent:', (err as { code?: unknown }).code ?? 'unknown');
      return say(502, 'Not sent.');
    }
    return say(200, 'Sent.');
  },
};

export function emailOf(report: Report, to: string): Email {
  const { kind, text, email, details, picture } = report;
  return {
    from: FROM,
    to,
    ...(email ? { replyTo: email } : {}),
    // Nothing of theirs: Cloudflare keeps subjects for a month. The number keeps them apart, since a
    // mailbox would make one conversation of all that are called the same.
    subject: `${kind === 'idea' ? 'Idea' : 'Problem'} ${crypto.randomUUID().slice(0, 6)}`,
    text: [
      text.trim() || '(They wrote nothing.)',
      email ? `Answer to: ${email}` : 'No address, so there is no way to answer.',
      details?.trim() && `----\n${details.trim()}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    ...(picture
      ? {
          attachments: [
            {
              content: bytesOf(picture),
              filename: 'window.jpg',
              type: 'image/jpeg',
              disposition: 'attachment' as const,
            },
          ],
        }
      : {}),
  };
}

/** Somebody with IPv6 has a whole network of addresses, which begin with the same four groups. */
function placeOf(address: string): string {
  if (!address.includes(':')) return address;
  const [start = '', end] = address.split('::');
  const groups = start.split(':').filter(Boolean);
  const after = end?.split(':').filter(Boolean) ?? [];
  const zeros = end === undefined ? 0 : 8 - groups.length - after.length;
  return [...groups, ...Array<string>(Math.max(0, zeros)).fill('0'), ...after]
    .slice(0, 4)
    .join(':');
}

/**
 * An attachment has to be bytes: a text goes into the file as it is, also when it is Base64, whatever
 * the documentation says (as of 2026-12-26).
 */
function bytesOf(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** By its first bytes, `FF D8 FF`. */
const isJpeg = (base64: string): boolean => base64.startsWith('/9j/');
