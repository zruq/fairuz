import { describe, expect, it } from 'vite-plus/test';
import {
  AppSettingsSchema,
  ArtifactPrimitiveSchema,
  ArtifactSchema,
  AttemptSchema,
  DrawingSchema,
  ErrorTypeSchema,
  MistakeSchema,
  PreferredModelsSchema,
  ProviderEventSchema,
  ReadPdfPageToolInputSchema,
  RpcRequestSchema,
  RpcResponseSchema,
  RpcServerEventSchema,
  RpcServerMessageSchema,
  ThreadDeleteResultSchema,
  ThreadTurnRestartResultSchema,
  UiLocalePreferenceSchema,
  UiLocaleSchema,
  UpdateAppSettingsInputSchema,
} from './index.ts';

describe('@fairuz/contracts', () => {
  it('enforces the locked artifact primitives', () => {
    expect(ArtifactPrimitiveSchema.options).toEqual(['thread', 'assessment', 'mistake']);
    expect(ArtifactPrimitiveSchema.safeParse('custom_view').success).toBe(false);
  });

  it('validates RPC requests and responses', () => {
    const req = RpcRequestSchema.parse({
      id: 'req-1',
      method: 'projects.create',
      params: { name: 'Linear Algebra', description: 'Axler + lecture notes' },
    });
    expect(req.method).toBe('projects.create');

    const okRes = RpcResponseSchema.parse({
      type: 'response',
      id: 'req-1',
      ok: true,
      result: { status: 'ok' },
    });
    expect(okRes.ok).toBe(true);

    const errRes = RpcResponseSchema.parse({
      type: 'response',
      id: 'req-1',
      ok: false,
      error: { code: 'INVALID_REQUEST', message: 'Bad params' },
    });
    expect(errRes.ok).toBe(false);

    expect(
      RpcServerMessageSchema.safeParse({
        type: 'response',
        id: 'req-1',
        ok: true,
        error: { code: 'BAD', message: 'Cannot pair ok:true with error' },
      }).success,
    ).toBe(false);
    expect(
      RpcServerMessageSchema.safeParse({
        type: 'response',
        id: 'req-1',
        ok: false,
      }).success,
    ).toBe(false);
    expect(
      RpcServerMessageSchema.parse({
        type: 'event',
        event: { kind: 'server.ready', serverVersion: '0.1.0', fts5Available: true },
      }).type,
    ).toBe('event');
  });

  it('validates normalized recordable provider events', () => {
    const ev = ProviderEventSchema.parse({
      kind: 'text.delta',
      sessionId: 'sess-1',
      turnId: 'turn-1',
      sequence: 1,
      timestamp: '2026-12-19T15:00:00.000Z',
      delta: 'Check the eigenvalue definition first.',
      raw: { upstream: 'fixture' },
    });
    expect(ev.kind).toBe('text.delta');

    const perm = ProviderEventSchema.parse({
      kind: 'permission.request',
      sessionId: 'sess-1',
      turnId: 'turn-1',
      sequence: 2,
      timestamp: '2026-12-19T15:00:01.000Z',
      request: {
        requestId: 'perm-1',
        sessionId: 'sess-1',
        turnId: 'turn-1',
        providerId: 'antigravity_cli',
        toolName: 'read_file',
        summary: 'Read /etc/hostname outside workspace',
        targetPath: '/etc/hostname',
        outsideWorkspace: true,
        command: null,
        options: [
          { optionId: 'allow_once', label: 'Allow once', kind: 'allow_once' },
          { optionId: 'deny', label: 'Deny', kind: 'deny' },
        ],
      },
    });
    expect(perm.kind).toBe('permission.request');
  });

  it('takes a file to add only with the file itself', () => {
    expect(
      RpcRequestSchema.safeParse({
        id: 'imp-1',
        method: 'resources.import',
        params: { projectId: 'proj_1' },
      }).success,
    ).toBe(false);

    const okImport = RpcRequestSchema.parse({
      id: 'imp-2',
      method: 'resources.import',
      params: {
        projectId: 'proj_1',
        fileName: 'notes.pdf',
        uploadId: 'up_0123456789abcdef0123456789abcdef',
      },
    });
    expect(okImport.method).toBe('resources.import');
  });

  it('validates artifact, attempt, mistake, drawing schemas and sample objects', () => {
    const sampleArtifacts = [
      {
        id: 'art_assessment',
        projectId: 'proj_1',
        primitive: 'assessment' as const,
        title: 'Diagnostic',
        pinned: true,
        schemaVersion: 1,
        skillId: 'diagnostic-quiz',
        createdAt: '2026-12-19T16:02:00.000Z',
        updatedAt: '2026-12-19T16:02:00.000Z',
        payload: {
          mode: 'practice' as const,
          timeLimitSeconds: null,
          instructions: 'Attempt before hints.',
          items: [
            {
              id: 'item_1',
              kind: 'mcq' as const,
              prompt: 'Eigenvalues of [[2,1],[1,2]]?',
              choices: [
                { id: 'a', text: '1 and 3', right: true },
                { id: 'b', text: '0 and 4' },
              ],
              hints: ['Check trace = 4'],
              rubric: 'Roots are 1 and 3.',
              citation: { pageNum: 1, label: 'p. 1' },
            },
            {
              id: 'item_2',
              kind: 'free_response' as const,
              prompt: 'Explain orthogonality.',
              choices: [],
              hints: ['Start with symmetry.'],
              rubric: 'Key step: (λ1-λ2)(v1^T v2)=0.',
              citation: { pageNum: 2, label: 'p. 2' },
            },
          ],
        },
      },
    ];

    expect(sampleArtifacts).toHaveLength(1);
    for (const sample of sampleArtifacts) {
      expect(ArtifactSchema.parse(sample)).toMatchObject({ primitive: sample.primitive });
    }

    const sampleMistakes = [
      {
        id: 'mst_1',
        projectId: 'proj_1',
        artifactId: 'art_mistake',
        threadId: null,
        errorType: 'execution_slip' as const,
        topic: 'Sign slip',
        resolved: false,
        createdAt: '2026-12-19T16:10:00.000Z',
        updatedAt: '2026-12-19T16:10:00.000Z',
      },
    ];
    for (const mistake of sampleMistakes) {
      expect(MistakeSchema.parse(mistake).errorType).toBeTruthy();
    }
    expect(ErrorTypeSchema.options).toEqual([
      'fact_or_rule_recall',
      'prerequisite_gap',
      'approach_selection',
      'conceptual_confusion',
      'execution_slip',
    ]);

    const attempt = AttemptSchema.parse({
      id: 'att_1',
      projectId: 'proj_1',
      artifactId: 'art_1',
      itemId: 'item_1',
      questionId: 'qst_1',
      runId: 'run_1',
      responseText: 'λ = 1, 3',
      isCorrect: true,
      createdAt: '2026-12-19T18:00:00.000Z',
    });
    expect(attempt.isCorrect).toBe(true);

    const drawing = DrawingSchema.parse({
      id: 'drw_1',
      projectId: 'proj_1',
      kind: 'ink',
      mimeType: 'image/png',
      imagePath: '/data/library/drawings/abc.png',
      width: 640,
      height: 360,
      createdAt: '2026-12-19T18:00:00.000Z',
    });
    expect(drawing.kind).toBe('ink');

    // Missing providerId MUST be rejected (no silent default to replay)
    expect(
      RpcRequestSchema.safeParse({
        id: 'msg-missing-provider',
        method: 'threads.sendMessage',
        params: {
          threadId: 'thr_1',
          content: 'Hello',
        },
      }).success,
    ).toBe(false);
  });

  it('has no page before the first', () => {
    expect(ReadPdfPageToolInputSchema.safeParse({ resourceId: 'res_1', pageNum: 0 }).success).toBe(
      false,
    );
  });

  it('has the settings of somebody who changed none, and takes only what it knows', () => {
    expect(AppSettingsSchema.parse({})).toEqual({
      preferredProviderId: null,
      preferredModels: {},
      preferredEfforts: {},
      favoriteModels: [],
      theme: 'system',
      locale: 'system',
      spelling: null,
      onboarding: 'new',
      plugins: {},
    });
    expect(UpdateAppSettingsInputSchema.parse({ theme: 'dark' })).toEqual({ theme: 'dark' });
    expect(UpdateAppSettingsInputSchema.parse({ locale: 'ar' })).toEqual({ locale: 'ar' });
    expect(UiLocalePreferenceSchema.parse('system')).toBe('system');
    expect(UiLocaleSchema.safeParse('system').success).toBe(false);
    expect(UpdateAppSettingsInputSchema.safeParse({ locale: 'fr-CA' }).success).toBe(false);
    expect(
      UpdateAppSettingsInputSchema.parse({
        preferredModels: { antigravity_cli: 'gemini-4-neon-high', opencode: null },
      }),
    ).toEqual({
      preferredModels: { antigravity_cli: 'gemini-4-neon-high', opencode: null },
    });
    const picked = {
      preferredEfforts: { claude_code: 'xhigh', codex_cli: null },
      favoriteModels: [{ providerId: 'claude_code', modelId: 'opus' }],
    };
    expect(UpdateAppSettingsInputSchema.parse(picked)).toEqual(picked);
    // An effort ends up on a command line, so it can never look like a flag or carry spaces.
    for (const effort of ['--model', 'high low', '', 'a"b']) {
      expect(
        UpdateAppSettingsInputSchema.safeParse({ preferredEfforts: { claude_code: effort } })
          .success,
      ).toBe(false);
    }
    expect(PreferredModelsSchema.safeParse({ opencode: 'gpt-4.1' }).success).toBe(true);
    expect(PreferredModelsSchema.safeParse({ unknown_provider: 'x' }).success).toBe(false);
    // None is a choice of its own, and null goes back to the languages of the computer.
    for (const spelling of [['fr', 'en-US'], [], null]) {
      expect(UpdateAppSettingsInputSchema.parse({ spelling })).toEqual({ spelling });
    }
    expect(UpdateAppSettingsInputSchema.safeParse({ spelling: ['../fr'] }).success).toBe(false);
    expect(UpdateAppSettingsInputSchema.safeParse({ theme: 'sepia' }).success).toBe(false);
  });

  it('takes away what stands around a message and the name of a model', () => {
    const { params } = RpcRequestSchema.parse({
      id: 'edit',
      method: 'threads.editMessage',
      params: {
        threadId: 'thr_1',
        messageId: 'msg_1',
        content: '  Revised question  ',
        providerId: 'antigravity_cli',
        model: '  gemini-4-neon-high  ',
      },
    });
    expect(params).toMatchObject({ content: 'Revised question', model: 'gemini-4-neon-high' });
  });

  it.each([
    [
      'a chat to delete',
      RpcRequestSchema,
      { id: 'r', method: 'threads.delete', params: { threadId: '' } },
      'params.threadId',
    ],
    [
      'an AI that it knows',
      RpcRequestSchema,
      {
        id: 'r',
        method: 'threads.editMessage',
        params: { threadId: 'thr_1', messageId: 'msg_1', content: 'Why?', providerId: 'gpt' },
      },
      'params.providerId',
    ],
    [
      'what chat is gone',
      RpcServerEventSchema,
      { kind: 'thread.deleted', projectId: 'p' },
      'threadId',
    ],
    [
      'the chat as it is now',
      RpcServerEventSchema,
      { kind: 'thread.updated', threadId: 't' },
      'detail',
    ],
    ['the chat it goes on in', ThreadTurnRestartResultSchema, { turnId: 'turn_2' }, 'detail'],
    ['the chat it deleted', ThreadDeleteResultSchema, {}, 'threadId'],
  ])('takes nothing without %s', (_what, schema, value, path) => {
    const { error } = schema.safeParse(value);
    expect(error?.issues.map((issue) => issue.path.join('.'))).toContain(path);
  });

  // The tests of the server make all the other calls.
  it('takes what only the window asks for, and what only a changed study aid tells', () => {
    for (const [method, params] of [
      ['settings.get', {}],
      ['projects.markOpened', { projectId: 'proj_1' }],
    ] as const) {
      expect(RpcRequestSchema.parse({ id: 'r', method, params })).toEqual({
        id: 'r',
        method,
        params,
      });
    }
    const reloaded = { kind: 'skills.reloaded', count: 11 };
    expect(RpcServerEventSchema.parse(reloaded)).toEqual(reloaded);
  });

  it('takes no message that is emptied', () => {
    expect(
      RpcRequestSchema.safeParse({
        id: 'edit-empty',
        method: 'threads.editMessage',
        params: {
          threadId: 'thr_1',
          messageId: 'msg_1',
          content: '',
          providerId: 'opencode',
        },
      }).success,
    ).toBe(false);

    expect(
      RpcRequestSchema.safeParse({
        id: 'edit-ws',
        method: 'threads.editMessage',
        params: {
          threadId: 'thr_1',
          messageId: 'msg_1',
          content: '   \n\t  ',
          providerId: 'opencode',
        },
      }).success,
    ).toBe(false);
  });
});
