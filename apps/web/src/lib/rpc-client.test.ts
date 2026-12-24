import { serverMessage } from '@fairuz/contracts';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  buildAuthenticatedWsUrl,
  buildCropImageUrl,
  buildResourceFileUrl,
  FairuzRpcClient,
  parseIncomingRpcMessage,
  WEB_IMPORT_TIMEOUT_MS,
} from './rpc-client.ts';

class SilentFakeWebSocket extends EventTarget {
  static readonly OPEN = 1;
  readyState = SilentFakeWebSocket.OPEN;
  sent: string[] = [];

  constructor(_url: string) {
    super();
    queueMicrotask(() => {
      this.dispatchEvent(new Event('open'));
    });
  }

  send(payload: string): void {
    this.sent.push(payload);
  }

  close(): void {
    this.readyState = 3;
    this.dispatchEvent(new Event('close'));
  }
}

describe('@fairuz/web rpc-client', () => {
  const originalWebSocket = globalThis.WebSocket;

  afterEach(() => {
    globalThis.WebSocket = originalWebSocket;
  });

  it('attaches the per-session token to the loopback WebSocket URL', () => {
    const bootstrap = {
      httpUrl: 'http://127.0.0.1:41234',
      wsUrl: 'ws://127.0.0.1:41234/rpc',
      sessionToken: '0123456789abcdef0123456789abcdef',
      serverVersion: '0.1.0-slice0',
    };
    const url = buildAuthenticatedWsUrl(bootstrap);
    expect(url).toBe('ws://127.0.0.1:41234/rpc?token=0123456789abcdef0123456789abcdef');
    expect(buildResourceFileUrl(bootstrap, 'res_1')).toBe(
      'http://127.0.0.1:41234/resources/res_1/file?token=0123456789abcdef0123456789abcdef',
    );
    const crop = { id: 'crop_abc', imagePath: 'C:\\library\\crops\\inked_1.png' };
    const token = 'token=0123456789abcdef0123456789abcdef';
    const address = 'http://127.0.0.1:41234/crops/crop_abc.png';
    expect(buildCropImageUrl(bootstrap, { ...crop, imagePath: null })).toBe(`${address}?${token}`);
    // Once more was drawn over it, it is another picture.
    expect(buildCropImageUrl(bootstrap, crop)).toBe(`${address}?v=inked_1.png&${token}`);
    expect(buildCropImageUrl(bootstrap, crop, 'msg_1')).toBe(
      `${address}?message=msg_1&v=inked_1.png&${token}`,
    );
  });

  it('parses server events and RPC responses via @fairuz/contracts', () => {
    const eventMsg = parseIncomingRpcMessage(
      JSON.stringify({
        type: 'event',
        event: {
          kind: 'server.ready',
          serverVersion: '0.1.0-slice0',
          fts5Available: true,
        },
      }),
    );
    expect(eventMsg.kind).toBe('event');

    const resMsg = parseIncomingRpcMessage(
      JSON.stringify({
        type: 'response',
        id: '1',
        ok: true,
        result: { projects: [] },
      }),
    );
    expect(resMsg.kind).toBe('response');
  });

  it('times out pending RPC calls when no valid response arrives', async () => {
    globalThis.WebSocket = SilentFakeWebSocket as unknown as typeof WebSocket;
    const client = new FairuzRpcClient({ requestTimeoutMs: 30 });
    await client.connect({
      httpUrl: 'http://127.0.0.1:41234',
      wsUrl: 'ws://127.0.0.1:41234/rpc',
      sessionToken: '0123456789abcdef0123456789abcdef',
      serverVersion: '0.1.0-slice0',
    });

    await expect(client.ping()).rejects.toThrow(/timed out after 30ms/);
    client.close();
  });

  describe('when the server is gone', () => {
    const BOOTSTRAP = {
      httpUrl: 'http://127.0.0.1:41234',
      wsUrl: 'ws://127.0.0.1:41234/rpc',
      sessionToken: '0123456789abcdef0123456789abcdef',
      serverVersion: '0.1.0',
    };
    const LATER = { ...BOOTSTRAP, wsUrl: 'ws://127.0.0.1:41235/rpc' };
    let sockets: SilentFakeWebSocket[];

    async function connected(options?: { newServerWaitMs?: number }) {
      sockets = [];
      globalThis.WebSocket = class extends SilentFakeWebSocket {
        constructor(url: string) {
          super(url);
          sockets.push(this);
        }
      } as unknown as typeof WebSocket;
      const client = new FairuzRpcClient(options);
      await client.connect(BOOTSTRAP);
      return client;
    }
    const methods = (socket: SilentFakeWebSocket | undefined) =>
      socket?.sent.map((payload) => (JSON.parse(payload) as { method: string }).method);

    it('sends what was asked meanwhile to the next one, in order and first', async () => {
      const client = await connected({ newServerWaitMs: 20 });
      const underWay = client.ping();
      // The shell can say so before or after the connection closes.
      client.expectNewServer();
      sockets[0]?.close();
      await expect(underWay).rejects.toThrow(/closed/);
      client.listProjects().catch(() => undefined);
      client.getProfile().catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 60));
      await client.connect(LATER);
      client.ping().catch(() => undefined);
      expect(methods(sockets[1])).toEqual(['projects.list', 'profile.get', 'health.ping']);
      client.close();
    });

    it('waits only a moment when no other server is announced', async () => {
      const client = await connected({ newServerWaitMs: 20 });
      sockets[0]?.close();
      await expect(client.ping()).rejects.toThrow(/closed/);
      await expect(client.ping()).rejects.toThrow(/not connected/);
    });

    it('fails at once after the page closed the connection itself', async () => {
      const client = await connected();
      client.close();
      await expect(client.ping()).rejects.toThrow(/not connected/);
    });

    it('gives up what waits when the page closes the connection', async () => {
      const client = await connected();
      sockets[0]?.close();
      const waiting = client.ping();
      client.close();
      await expect(waiting).rejects.toThrow(/closed/);
    });
  });

  it('waits for a file behind a link for as long as the app does, and then for its pages', async () => {
    globalThis.WebSocket = SilentFakeWebSocket as unknown as typeof WebSocket;
    const client = new FairuzRpcClient();
    await client.connect({
      httpUrl: 'http://127.0.0.1:41234',
      wsUrl: 'ws://127.0.0.1:41234/rpc',
      sessionToken: '0123456789abcdef0123456789abcdef',
      serverVersion: '0.1.0-slice0',
    });
    vi.useFakeTimers();
    try {
      const failed = vi.fn();
      const importing = client
        .importWebPage({ projectId: 'proj_1', address: 'https://a.example/big.pptx' })
        .catch(failed);
      // An hour for the file, and more than twenty minutes for LibreOffice.
      await vi.advanceTimersByTimeAsync(80 * 60_000);
      expect(failed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(WEB_IMPORT_TIMEOUT_MS - 80 * 60_000);
      await importing;
      expect(failed).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
      client.close();
    }
  });

  it('says with a message which AI answers it, also that it is the default of the provider', async () => {
    globalThis.WebSocket = SilentFakeWebSocket as unknown as typeof WebSocket;
    const send = vi.spyOn(SilentFakeWebSocket.prototype, 'send');
    const client = new FairuzRpcClient();
    await client.connect({
      httpUrl: 'http://127.0.0.1:41234',
      wsUrl: 'ws://127.0.0.1:41234/rpc',
      sessionToken: '0123456789abcdef0123456789abcdef',
      serverVersion: '0.1.0-slice0',
    });
    const ai = { providerId: 'claude_code', model: null, effort: 'high' } as const;
    client.sendMessage({ threadId: 'thr_1', content: 'Why?', ...ai }).catch(() => undefined);
    expect(JSON.parse(send.mock.lastCall![0])).toMatchObject({
      method: 'threads.sendMessage',
      params: { threadId: 'thr_1', content: 'Why?', ...ai },
    });
    // All that a message can bring gets there: what is left out here is lost without a word.
    const brings = {
      quizRef: { artifactId: 'art', runId: 'run' },
      workRef: { source: { kind: 'plugin_item', id: 'plan' }, partId: 'item' } as const,
      answerRef: { messageId: 'm', answers: [['Yes']] },
      skillId: 'quiz',
    };
    client.sendMessage({ threadId: 'thr_1', content: '', ...ai, ...brings }).catch(() => undefined);
    expect(JSON.parse(send.mock.lastCall![0])).toMatchObject({ params: brings });
    send.mockRestore();
    client.close();
  });

  it('sends a file ahead of its import, and says why one was refused', async () => {
    globalThis.WebSocket = SilentFakeWebSocket as unknown as typeof WebSocket;
    const client = new FairuzRpcClient();
    await client.connect({
      httpUrl: 'http://127.0.0.1:41234',
      wsUrl: 'ws://127.0.0.1:41234/rpc',
      sessionToken: '0123456789abcdef0123456789abcdef',
      serverVersion: '0.1.0-slice0',
    });
    const uploadId = 'up_0123456789abcdef0123456789abcdef';
    const answers = [
      () => Response.json({ uploadId }),
      () =>
        Response.json(
          { error: serverMessage('file_too_large', { maxMb: 1024 }, 'Upload exceeds 1024 MB') },
          { status: 400 },
        ),
      () => new Response('<html>', { status: 502 }),
      () => {
        throw new TypeError('Failed to fetch');
      },
    ];
    const send = vi.fn(async (_url: string, _init: RequestInit) => answers.shift()!());
    vi.stubGlobal('fetch', send);
    try {
      const file = new Blob(['pages']);
      await expect(client.uploadFile(file)).resolves.toBe(uploadId);
      expect(send).toHaveBeenCalledWith(
        'http://127.0.0.1:41234/uploads?token=0123456789abcdef0123456789abcdef',
        expect.objectContaining({ method: 'POST', body: file }),
      );
      await expect(client.uploadFile(file)).rejects.toThrow('The limit is 1024 MB.');
      await expect(client.uploadFile(file)).rejects.toMatchObject({
        notice: { code: 'upload_failed' },
      });
      await expect(client.uploadFile(file)).rejects.toMatchObject({
        notice: { code: 'upload_failed' },
      });
    } finally {
      vi.unstubAllGlobals();
      client.close();
    }
  });
});
