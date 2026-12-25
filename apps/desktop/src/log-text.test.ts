import { inspect } from 'node:util';
import { describe, expect, it } from 'vite-plus/test';
import { LogText } from './log-text.ts';

const text = new LogText({
  app: ['/opt/Fairuz/resources', '/home/leila/dev/fairuz'],
  data: '/home/leila/.local/share/fairuz',
  home: '/home/leila',
  user: 'leila',
});
const server = (said: string) => text.entry(said, { from: 'process' });
const page = (said: string) => text.entry(said, { from: 'window' });
/** As `console.error('[fairuz] …', err)` prints it. */
const printed = (err: unknown, what = '[fairuz] reading pages for search failed:') =>
  server(`${what} ${inspect(err)}`)!;

describe('what the learner reads or writes', () => {
  it('leaves out the words of an error, and keeps its kind and where it came from', () => {
    const err = new Error('No such term in this glossary: Heartbreak\nand a second line of it');
    err.stack = `${err.stack!.split('\n    at ')[0]}\n    at GlossaryTools.change (file:///opt/Fairuz/resources/server/dist/cli.mjs:120:13)`;
    expect(printed(err)).toBe(
      [
        '[fairuz] reading pages for search failed: Error: ‹…›',
        '  ‹…›',
        '    at GlossaryTools.change (‹app›/server/dist/cli.mjs:120:13)',
      ].join('\n'),
    );
  });

  it('writes only what it knows of an error in the words of the engine', () => {
    const thrown = (run: () => unknown) => {
      try {
        run();
      } catch (err) {
        return err as Error;
      }
      throw new Error('It did not throw.');
    };
    const title = 'Leave him now' as unknown as object;
    const errors: [Error, string][] = [
      [thrown(() => 'title' in title), '‹…›'],
      [thrown(() => new Map([title] as never)), '‹…›'],
      [thrown(() => BigInt('Leave him now')), '‹…›'],
      [thrown(() => JSON.parse('{"Leave him":x}')), 'not valid JSON'],
      [thrown(() => JSON.parse('Leave him now')), 'not valid JSON'],
      [
        thrown(() => (undefined as never as { him: string }).him),
        'Cannot read properties of undefined',
      ],
      [new TypeError('No deck called Leave him now'), '‹…›'],
      [new RangeError('Unknown node type: Leave him now'), '‹…›'],
      [
        new TypeError(`Cannot create property 'x' on string 'She said 'Leave him' to me now'`),
        '‹…›',
      ],
      [new SyntaxError('Leave him now is not valid JSON'), 'not valid JSON'],
      [new TypeError('Leave him now is not a function'), 'is not a function'],
    ];
    for (const [err, words] of errors) {
      const [first] = printed(err).split('\n');
      expect(first, err.message).toBe(
        `[fairuz] reading pages for search failed: ${err.name}: ${words}`,
      );
      expect(printed(err), err.message).not.toMatch(/him/);
    }
  });

  it('is not misled by what looks like a code, a kind of error or a property', () => {
    for (const said of [
      'Error: EPUB has no chapter named My Secret',
      'Error: EINSTEIN AND HIS SECRET is not a page',
      'Error: read the whole of my secret about ELENA',
      'Error [ZodError]: my secret',
      'Error [ERR_MY secret]: x',
      'NoSuchTerm: my secret',
      'my secret',
      `Error: x\nError bars of my secret`,
      `Error: x\n  code: 'My secret'`,
      `Error: x\n  status: 'my secret',`,
      `Error: x\n  code: 'SECRET'`,
      `Error: x\n  syscall: 'secret'`,
      'Error: x\nError:My secret source could not be loaded',
      'Error:My secret source could not be loaded',
      'Error: /home/leila/to-read/Secret.pdf: ENOENT: no such file',
      'Error: my-secret-read-me.pdf ENOENT',
      `Error: x\n  path: '/tmp/secret'`,
      'Error: x\n    at the end of my secret garden 10:30:00',
      'Error: x\n  [cause]: my secret',
      'Error: x\n  [cause]: my secret Error: y',
      'Error: x\n    at my secret (/opt/Fairuz/resources/a.js:1:2)',
    ]) {
      for (const kept of [server(`[fairuz] it failed: ${said}`), page(said)]) {
        expect(kept ?? '', said).not.toMatch(/secret/i);
      }
    }
  });

  it('leaves out names of files, whatever is in them', () => {
    const files = [
      '/home/leila/Documents/Divorce papers.pdf',
      "/home/leila/Documents/Leila's 'last' will.pdf",
      '/home/leila/Report (final) divorce.pdf',
      '/home/leila/Marriage: how to leave, a will.pdf',
      '/mnt/usb/Divorce papers.pdf',
      'file:///media/usb/Divorce%20papers.pdf',
      'file:///D:/Divorce%20papers.pdf',
      String.raw`C:\Users\leila\Desktop\Divorce papers.pdf`,
      String.raw`\\nas\share\Divorce papers.pdf`,
      '/home/leila/.local/share/fairuz/plugins/Divorce papers.pdf',
      '/home/leila/كتب/ألف ليلة.pdf',
    ];
    for (const path of files) {
      const missing = Object.assign(
        new Error(`ENOENT: no such file or directory, open '${path}'`),
        {
          errno: -2,
          code: 'ENOENT',
          syscall: 'open',
          path,
        },
      );
      for (const kept of [
        printed(missing),
        server(`[fairuz] ${path}: could not be read`)!,
        server(`[fairuz] ${path}`)!,
        page(`Error: x\n    at read (${path}:1:2)`)!,
        text.plain(missing.message),
      ]) {
        expect(kept, path).not.toMatch(
          /Divorce|papers|will|last|Marriage|Report|leila|usb|nas|ليلة/i,
        );
      }
      expect(printed(missing)).toContain(
        'Error: ENOENT: no such file or directory, open ‹file›.pdf',
      );
      expect(printed(missing)).toContain(`\n  code: 'ENOENT',`);
    }
    const odd = `Error: ENOENT: no such file or directory, open '/home/leila/My.secret'`;
    expect(server(`[fairuz] it failed: ${odd}`)).not.toMatch(/secret/);
  });

  it('keeps nothing of what is not from Fairuz', () => {
    expect(server('Chapter one. It was a dark night.')).toBeNull();
    expect(page('some library says: my secret title')).toBeNull();
    expect(page('It broke.\nError: my secret title')).toBeNull();
  });

  it('leaves out what an error has besides its words, and keeps the one behind it', () => {
    const err = Object.assign(new Error('x', { cause: new Error('my secret cause') }), {
      code: 'E_ONE',
      input: { title: 'my secret title', text: ['my secret line'] },
      errors: [new Error('my secret among others')],
    });
    expect(printed(err)).not.toMatch(/secret/);
    expect(printed(err)).toContain('cause: Error: ‹…›');
  });

  it('is done with a long line at once', () => {
    const began = performance.now();
    for (const part of ['{"a":"b",', 'A', "'a ", '/a b', 'a@', '‹…›:', 'Error: ', 'é ']) {
      const long = part.repeat(20_000);
      server(`[fairuz] ${long}`);
      server(`[fairuz] it failed: TypeError: ${long}`);
      text.plain(long);
    }
    expect(performance.now() - began).toBeLessThan(1_000);
  });
});

describe('a line in anybody’s words', () => {
  it('has nothing in it that is quoted', () => {
    for (const quoted of [
      `'my secret title'`,
      `"my secret title"`,
      '`my secret title`',
      '“my secret title”',
      '‘my secret title’',
      '«my secret title»',
      `'it isn't my secret title'`,
      `"she said "my secret" title"`,
      `"my secret title is never closed`,
      `'my secret title is never closed`,
    ]) {
      expect(text.plain(`could not use ${quoted}`), quoted).toBe('could not use ‹…›');
    }
    // The apostrophe of a word is no quote.
    expect(text.plain(`couldn't close what wasn’t open`)).toBe(`couldn't close what wasn’t open`);
    expect(text.plain('HTTP 500: {"error":{"message":"my secret"}}')).toBe('HTTP 500: {‹…›}}');
  });

  it('has no words in other scripts or with accents', () => {
    expect(server('[fairuz] could not read ألف ليلة وليلة now')).not.toMatch(/ل/);
    expect(server('[fairuz] could not read Les Misérables now')).not.toMatch(/Mis/);
  });
});

describe('keys, links and addresses', () => {
  it('leaves them out', () => {
    const secrets = [
      'sk-proj-abcdefghijklmnop1234',
      'sk-ant-api03-Zz9_-abcdef',
      'sess-abc123def',
      'AIzaSyA1234567890abcdefghijk',
      'ghp_abcdefghijklmnop',
      'ya29.a0AfH6SMBx-abc',
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abc_def',
      '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a6978',
      '4/0AbCdEfGh12',
      'WXYZ-1234',
      '482913',
    ];
    for (const secret of secrets) {
      expect(server(`[fairuz] refused ${secret} by the service`), secret).toBe(
        '[fairuz] refused ‹…› by the service',
      );
    }
    for (const said of [
      'Authorization: Bearer abcdefgh',
      'token=hunter2',
      'api_key: hunter2',
      '{"password":"hunter2"}',
      'cookie: hunter2',
    ]) {
      expect(text.plain(`refused ${said}`), said).not.toMatch(/hunter2|abcdefgh/);
    }
    expect(server('[fairuz] mail to someone.else+x@example.co.uk bounced')).toBe(
      '[fairuz] mail to ‹address› bounced',
    );
  });

  it('keeps of a link only which service it was, and only for those Fairuz uses', () => {
    expect(server('[fairuz] https://api.openai.com/v1/x?key=abc answered 500')).toBe(
      '[fairuz] api.openai.com answered 500',
    );
    expect(server('[fairuz] https://accounts.google.com/o/oauth2?code=4/0Ab answered 400')).toBe(
      '[fairuz] ‹link› answered 400',
    );
    expect(server('[fairuz] http://127.0.0.1:42000/rpc?token=abc closed')).toBe(
      '[fairuz] ‹local› closed',
    );
  });

  it('keeps ids, which say nothing', () => {
    const id = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    expect(server(`[fairuz] page 3 of ${id} could not be read`)).toContain(id);
  });
});

describe('who and where they are', () => {
  it('shortens the folders, however they are written', () => {
    expect(server('[fairuz] /home/leila/.local/share/fairuz/logs is full')).toBe(
      '[fairuz] ‹data›/‹…›',
    );
    expect(server('[fairuz] by leila')).toBe('[fairuz] by ‹user›');
    const windows = new LogText({
      app: [String.raw`C:\Users\Leïla B\AppData\Local\Programs\Fairuz\resources`],
      data: String.raw`C:\Users\Leïla B\AppData\Local\Fairuz`,
      home: String.raw`C:\Users\Leïla B`,
      user: 'Leïla B',
    });
    for (const frame of [
      String.raw`    at run (C:\Users\Leïla B\AppData\Local\Programs\Fairuz\resources\server\dist\cli.mjs:1:2)`,
      '    at run (file:///C:/Users/Le%C3%AFla%20B/AppData/Local/Programs/Fairuz/resources/server/dist/cli.mjs:1:2)',
    ]) {
      const kept = windows.entry(`[fairuz] x: TypeError: y\n${frame}`, { from: 'process' });
      expect(kept, frame).not.toMatch(/Le/);
      expect(kept).toMatch(/at run \(‹app›[\\/]server[\\/]dist[\\/]cli\.mjs:1:2\)/);
    }
  });

  it('finds a folder with a common name only where it is a folder', () => {
    const root = new LogText({ app: ['/app'], data: '/root/.fairuz', home: '/root', user: 'me' });
    const kept = root.entry('[fairuz] the app at the root of /root/.fairuz/logs', {
      from: 'process',
    });
    expect(kept).toBe('[fairuz] the app at the root of ‹data›/‹…›');
  });
});

describe('what helps to find the reason', () => {
  it('keeps the places in the code, the codes and what is known', () => {
    const kept = page(
      [
        `Uncaught TypeError: Cannot read properties of undefined (reading 'title')`,
        '    at Chat (fairuz://app/assets/index-B1x2.js:12:3456)',
        '    at http://localhost:5173/src/components/tutor-pane.tsx?t=17:120:13',
        '    at Object.x (fairuz-plugin://pomodoro/index.js:1:2)',
        '    at async node:internal/process/task_queues:95:5',
        '    at new Chat [as made] (fairuz://app/a.js:1:2)',
        '    at <anonymous>',
      ].join('\n'),
    );
    expect(kept).toBe(
      [
        'Uncaught TypeError: Cannot read properties of undefined',
        '    at Chat (‹app›/assets/index-B1x2.js:12:3456)',
        '    at ‹local›/src/components/tutor-pane.tsx:120:13',
        '    at Object.x (‹plugin›/pomodoro/index.js:1:2)',
        '    at node:internal/process/task_queues:95:5',
        '    at new Chat [as made] (‹app›/a.js:1:2)',
        '    at <anonymous>',
      ].join('\n'),
    );
    const words = (said: string) => server(`[fairuz] it failed: ${said}`)!.slice(20);
    expect(words('Error: Minified React error #31; visit https://react.dev')).toBe(
      'Error: Minified React error #31',
    );
    expect(words('Error: spawn /usr/bin/codex ENOENT')).toBe(
      'Error: ENOENT: no such file or directory, spawn',
    );
    expect(words('Error: connect ECONNREFUSED 127.0.0.1:80')).toBe(
      'Error: ECONNREFUSED: connection refused, connect',
    );
    expect(words('Error: net::ERR_INTERNET_DISCONNECTED')).toBe(
      'Error: net::ERR_INTERNET_DISCONNECTED',
    );
    expect(words('Error [ERR_SQLITE_ERROR]: UNIQUE constraint failed: a.b')).toBe(
      'Error [ERR_SQLITE_ERROR]: constraint failed',
    );
  });

  it('keeps our own words and facts', () => {
    for (const line of [
      '[fairuz] a reply failed: claude_code, provider_error, status 529, overloaded_error',
      '[fairuz] the local server stopped by itself: Signal SIGKILL',
      '[fairuz/rpc] notes.save failed: internal_error',
      '[fairuz] the local server did not stop in time; ending it',
    ]) {
      expect(server(line)).toBe(line);
    }
  });
});
