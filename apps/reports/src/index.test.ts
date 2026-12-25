import { expect, it, vi } from 'vite-plus/test';
import receiver, { type Env } from './index.ts';

const BYTES = [0xff, 0xd8, 0xff, 0xe0, 0, 1, 127, 128, 255];
const JPEG = Buffer.from(BYTES).toString('base64');
const PROBLEM = { kind: 'problem', text: 'It stopped.\r\nBcc: x@example.com' };

function setup({ allows = () => true }: { allows?: (key: string) => boolean } = {}) {
  const send = vi.fn((_email: unknown): Promise<unknown> => Promise.resolve({}));
  const limit = { limit: ({ key }: { key: string }) => Promise.resolve({ success: allows(key) }) };
  const env = { EMAIL: { send }, REPORT_TO: 'inbox@example.com', ONE: limit, ALL: limit } as Env;
  const post = async (body: unknown, headers: Record<string, string> = {}, method = 'POST') => {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    const answer = await receiver.fetch(
      new Request('https://reports.fairuz.app/', {
        method,
        ...(method === 'POST' ? { body: text } : {}),
        headers: {
          'content-type': 'application/json',
          'content-length': String(Buffer.byteLength(text)),
          ...headers,
        },
      }),
      env,
    );
    return answer.status;
  };
  return { send, post };
}

it('passes on what was sent, and answers to whoever left an address', async () => {
  const { send, post } = setup();
  const report = { ...PROBLEM, email: 'a@example.com', details: 'Fairuz 0.1.0', picture: JPEG };
  expect(await post(report)).toBe(200);
  expect(send).toHaveBeenCalledExactlyOnceWith({
    from: { email: 'reports@fairuz.app', name: 'Fairuz' },
    to: 'inbox@example.com',
    replyTo: 'a@example.com',
    subject: expect.stringMatching(/^Problem [\da-f]{6}$/),
    text: 'It stopped.\r\nBcc: x@example.com\n\nAnswer to: a@example.com\n\n----\nFairuz 0.1.0',
    attachments: [
      {
        // Not as text: that would be what is in the file.
        content: new Uint8Array(BYTES),
        filename: 'window.jpg',
        type: 'image/jpeg',
        disposition: 'attachment',
      },
    ],
  });
});

it('passes on a report without words, and an idea', async () => {
  const { send, post } = setup();
  expect(await post({ kind: 'problem', text: '', details: 'Fairuz 0.1.0' })).toBe(200);
  expect(await post({ kind: 'idea', text: 'أودّ أن أطبع ملاحظاتي' })).toBe(200);
  const [problem, idea] = send.mock.calls.map(
    ([email]) => email as { subject: string; text: string },
  );
  expect(problem!.text).toMatch(/^\(They wrote nothing\.\)/);
  expect(idea!.text).toMatch(/^أودّ أن أطبع ملاحظاتي/);
  // Cloudflare keeps the subject for a while.
  expect(idea!.subject).toMatch(/^Idea [\da-f]{6}$/);
});

it('refuses everything else', async () => {
  const { send, post } = setup();
  expect(await post('', {}, 'GET')).toBe(405);
  expect(await post(PROBLEM, { origin: 'https://example.com' })).toBe(403);
  expect(await post(PROBLEM, { 'content-type': 'text/plain' })).toBe(415);
  expect(await post(PROBLEM, { 'content-length': '99999999' })).toBe(413);
  expect(await post('not json')).toBe(400);
  expect(await post({ kind: 'idea', text: '  ' })).toBe(400);
  expect(await post({ ...PROBLEM, to: 'someone@example.com' })).toBe(400);
  expect(await post({ ...PROBLEM, email: 'a@example.com, b@example.com' })).toBe(400);
  expect(await post({ ...PROBLEM, email: 'a@example.com\nBcc: b@example.com' })).toBe(400);
  expect(await post({ ...PROBLEM, email: 'a\0b@example.com' })).toBe(400);
  expect(await post({ ...PROBLEM, picture: Buffer.from('<html>').toString('base64') })).toBe(400);
  expect(send).not.toHaveBeenCalled();
});

it('has limits, for one place and for all of them', async () => {
  for (const full of ['1.2.3.4', 'all']) {
    const { send, post } = setup({ allows: (key) => key !== full });
    expect(await post(PROBLEM, { 'cf-connecting-ip': '1.2.3.4' })).toBe(429);
    expect(send).not.toHaveBeenCalled();
  }
});

it('takes a network of IPv6 for one place, and does not count junk for all', async () => {
  const seen: string[] = [];
  const { post } = setup({ allows: (key) => seen.push(key) > 0 });
  for (const address of ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::9', '2001:db8::7'])
    await post('junk', { 'cf-connecting-ip': address });
  expect(seen).toEqual(['2001:db8:1:2', '2001:db8:1:2', '2001:db8:0:0']);
});

it('says so when the email did not go out, and logs nothing of the report', async () => {
  const { send, post } = setup();
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  send.mockRejectedValue(Object.assign(new Error('It stopped.'), { code: 'E_DELIVERY_FAILED' }));
  expect(await post(PROBLEM)).toBe(502);
  expect(said.mock.calls).toEqual([['not sent:', 'E_DELIVERY_FAILED']]);
  said.mockRestore();
});
