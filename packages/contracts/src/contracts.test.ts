import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';
import {
  AppSettingsSchema,
  ArtifactPrimitiveSchema,
  ArtifactSchema,
  ActiveViewContextSchema,
  AttemptSchema,
  DrawingSchema,
  ErrorTypeSchema,
  GetArtifactToolInputSchema,
  MistakeSchema,
  NotePageSchema,
  PreferredModelsSchema,
  ProviderEventSchema,
  ProviderModelsResultSchema,
  ReadPdfPageToolInputSchema,
  RpcRequestSchema,
  RpcResponseSchema,
  RpcServerEventSchema,
  RpcServerMessageSchema,
  SkillFrontmatterSchema,
  ThreadDeleteResultSchema,
  ThreadTurnRestartResultSchema,
  UiLocalePreferenceSchema,
  UiLocaleSchema,
  UpdateAppSettingsInputSchema,
} from './index.ts';

function parseSimpleYamlFrontmatter(markdown: string): Record<string, unknown> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown);
  if (!match?.[1]) {
    throw new Error('Missing YAML frontmatter');
  }
  const result: Record<string, unknown> = {};
  const lines = match[1].split(/\r?\n/);
  let currentObjectKey: string | null = null;
  let currentListKey: string | null = null;

  for (const line of lines) {
    if (!line.trim()) continue;
    const listMatch = /^\s{4}-\s+(.+)$/.exec(line);
    if (listMatch?.[1] && currentObjectKey && currentListKey) {
      const parent = result[currentObjectKey] as Record<string, unknown>;
      const list = parent[currentListKey] as string[];
      list.push(listMatch[1].trim());
      continue;
    }
    const nestedMatch = /^\s{2}([A-Za-z0-9_]+):\s*(.*)$/.exec(line);
    if (nestedMatch?.[1] && currentObjectKey) {
      const parent = result[currentObjectKey] as Record<string, unknown>;
      const val = nestedMatch[2]?.trim() ?? '';
      if (val === '[]') {
        parent[nestedMatch[1]] = [];
        currentListKey = null;
      } else if (val === '') {
        parent[nestedMatch[1]] = [];
        currentListKey = nestedMatch[1];
      } else {
        parent[nestedMatch[1]] = val;
        currentListKey = null;
      }
      continue;
    }
    const topMatch = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(line);
    if (topMatch?.[1]) {
      const key = topMatch[1];
      const raw = topMatch[2]?.trim() ?? '';
      currentListKey = null;
      if (raw === '') {
        result[key] = {};
        currentObjectKey = key;
      } else {
        currentObjectKey = null;
        result[key] = /^\d+$/.test(raw) ? Number(raw) : raw;
      }
    }
  }
  return result;
}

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

  it('validates the frontmatter of a skill that comes with Fairuz', () => {
    const currentDir = dirname(fileURLToPath(import.meta.url));
    const skillPath = resolve(currentDir, '../../../skills/about-project.md');
    const markdown = readFileSync(skillPath, 'utf8');
    const frontmatter = parseSimpleYamlFrontmatter(markdown);
    const parsed = SkillFrontmatterSchema.parse(frontmatter);
    expect(parsed.id).toBe('about-project');
    expect(parsed.primitive).toBe('thread');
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

    const sampleSkills = [
      {
        id: 'read-together',
        name: 'Reading Together',
        description: 'Reads a chapter with the learner.',
        primitive: 'thread' as const,
        pack: 'reading',
        chipLabel: 'Read it together',
        schemaVersion: 1,
      },
    ];
    for (const frontmatter of sampleSkills) {
      expect(SkillFrontmatterSchema.parse(frontmatter).schemaVersion).toBe(1);
    }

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

    expect(
      RpcRequestSchema.parse({
        id: 'art-save-1',
        method: 'artifacts.save',
        params: {
          projectId: 'proj_1',
          primitive: 'assessment',
          title: 'Exam',
          payload: { items: [] },
        },
      }).method,
    ).toBe('artifacts.save');

    expect(
      RpcRequestSchema.parse({
        id: 'msg-draw-1',
        method: 'threads.sendMessage',
        params: {
          threadId: 'thr_1',
          content: 'Check my sketch',
          providerId: 'opencode',
          drawingIds: ['drw_1'],
        },
      }).method,
    ).toBe('threads.sendMessage');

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

    expect(
      RpcRequestSchema.parse({
        id: 'set-get-1',
        method: 'settings.get',
        params: {},
      }).method,
    ).toBe('settings.get');

    expect(
      RpcRequestSchema.parse({
        id: 'set-upd-1',
        method: 'settings.update',
        params: { preferredProviderId: 'antigravity_cli' },
      }).method,
    ).toBe('settings.update');

    expect(
      RpcRequestSchema.parse({
        id: 'proj-open-1',
        method: 'projects.markOpened',
        params: { projectId: 'proj_1' },
      }).method,
    ).toBe('projects.markOpened');

    expect(
      RpcServerEventSchema.parse({
        kind: 'skills.reloaded',
        count: 11,
      }).kind,
    ).toBe('skills.reloaded');
  });

  it('validates ActiveViewContext, read_pdf_page, get_artifact, and sendMessage activeView', () => {
    expect(ReadPdfPageToolInputSchema.parse({ resourceId: 'res_1', pageNum: 3 })).toEqual({
      resourceId: 'res_1',
      pageNum: 3,
    });
    expect(ReadPdfPageToolInputSchema.safeParse({ resourceId: 'res_1', pageNum: 0 }).success).toBe(
      false,
    );
    expect(GetArtifactToolInputSchema.parse({ artifactId: 'art_1' })).toEqual({
      artifactId: 'art_1',
    });

    const pdfView = ActiveViewContextSchema.parse({
      kind: 'pdf',
      resourceId: 'res_1',
      pageNum: 7,
      selection: {
        captureKind: 'text_highlight',
        bbox: { x: 0.1, y: 0.2, width: 0.5, height: 0.1 },
        extractedText: 'Eigenvalue equation',
      },
    });
    expect(pdfView.kind).toBe('pdf');

    const artView = ActiveViewContextSchema.parse({
      kind: 'artifact',
      artifactId: 'art_42',
    });
    expect(artView.kind).toBe('artifact');

    const rpc = RpcRequestSchema.parse({
      id: 'msg-view-1',
      method: 'threads.sendMessage',
      params: {
        threadId: 'thr_1',
        content: 'Explain this',
        providerId: 'opencode',
        activeView: pdfView,
      },
    });
    expect(rpc.method).toBe('threads.sendMessage');
    if (rpc.method === 'threads.sendMessage') {
      expect(rpc.params.activeView).toEqual(pdfView);
    }
  });
  it('validates note-page RPCs, crop delete keepNote, notePage events, and note/theme settings', () => {
    const notePage = NotePageSchema.parse({
      id: 'np_1',
      projectId: 'proj_1',
      title: 'Convergence',
      anchor: {
        cropId: 'crop_1',
        resourceId: 'res_1',
        pageNum: 3,
        detached: false,
      },
      excerpt: 'Ce passage définit la convergence.',
      createdAt: '2026-12-20T10:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
    });
    expect(notePage.anchor?.cropId).toBe('crop_1');
    expect(
      NotePageSchema.parse({
        id: 'np_2',
        projectId: 'proj_1',
        title: 'Standalone',
        createdAt: '2026-12-20T10:00:00.000Z',
        updatedAt: '2026-12-20T10:00:00.000Z',
      }),
    ).toMatchObject({ anchor: null, excerpt: '' });

    // Removed legacy notes.* RPCs and note.* events must be rejected.
    for (const method of [
      'notes.list',
      'notes.create',
      'notes.update',
      'notes.delete',
      'notes.generate',
    ] as const) {
      expect(RpcRequestSchema.safeParse({ id: 'legacy', method, params: {} }).success).toBe(false);
    }
    expect(RpcServerEventSchema.safeParse({ kind: 'note.saved', note: notePage }).success).toBe(
      false,
    );
    expect(
      RpcServerEventSchema.safeParse({
        kind: 'note.deleted',
        projectId: 'proj_1',
        resourceId: 'res_1',
        noteId: 'note_1',
        cropId: 'crop_1',
      }).success,
    ).toBe(false);

    // New notePages.* RPCs and crops.delete keepNote.
    expect(
      RpcRequestSchema.safeParse({
        id: '1',
        method: 'notePages.ensureForCrop',
        params: { cropId: 'crop_1', markdown: 'Hello' },
      }).success,
    ).toBe(true);
    expect(
      RpcRequestSchema.safeParse({
        id: '2',
        method: 'notePages.suggestForCrop',
        params: { cropId: 'crop_1', providerId: 'opencode' },
      }).success,
    ).toBe(true);
    expect(
      RpcRequestSchema.safeParse({
        id: '3',
        method: 'notePages.suggestForCrop',
        params: { cropId: 'crop_1', providerId: 'gpt' },
      }).success,
    ).toBe(false);
    expect(
      RpcRequestSchema.safeParse({
        id: '4',
        method: 'notePages.detach',
        params: { notePageId: 'np_1' },
      }).success,
    ).toBe(true);
    expect(
      RpcRequestSchema.safeParse({
        id: '5',
        method: 'crops.delete',
        params: { cropId: 'crop_1', keepNote: true },
      }).success,
    ).toBe(true);

    expect(
      RpcServerEventSchema.safeParse({
        kind: 'notePage.saved',
        projectId: 'proj_1',
        notePage,
      }).success,
    ).toBe(true);
    expect(
      RpcServerEventSchema.safeParse({
        kind: 'notePage.deleted',
        projectId: 'proj_1',
        notePageId: 'np_1',
        cropId: 'crop_1',
      }).success,
    ).toBe(true);
    expect(
      RpcServerEventSchema.safeParse({
        kind: 'notePage.deleted',
        projectId: 'proj_1',
        notePageId: 'np_2',
        cropId: null,
      }).success,
    ).toBe(true);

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

    expect(
      RpcRequestSchema.parse({
        id: 'pm-1',
        method: 'providers.listModels',
        params: { providerId: 'antigravity_cli' },
      }),
    ).toEqual({
      id: 'pm-1',
      method: 'providers.listModels',
      params: { providerId: 'antigravity_cli', forceRefresh: false },
    });
    expect(
      ProviderModelsResultSchema.parse({
        providerId: 'opencode',
        models: [{ id: 'gpt-4.1-mini', label: 'gpt-4.1-mini' }],
        defaultModelId: 'gpt-4.1-mini',
        supportsCustomModel: true,
      }),
    ).toEqual({
      providerId: 'opencode',
      models: [{ id: 'gpt-4.1-mini', label: 'gpt-4.1-mini' }],
      defaultModelId: 'gpt-4.1-mini',
      supportsCustomModel: true,
    });
    expect(
      RpcRequestSchema.parse({
        id: 'msg-model-1',
        method: 'threads.sendMessage',
        params: {
          threadId: 'thr_1',
          content: 'Hello',
          providerId: 'antigravity_cli',
          model: 'gemini-4-neon-high',
        },
      }),
    ).toMatchObject({
      method: 'threads.sendMessage',
      params: { model: 'gemini-4-neon-high' },
    });
  });

  it('validates threads.delete request, result, and thread.deleted event', () => {
    const req = RpcRequestSchema.parse({
      id: 'del-1',
      method: 'threads.delete',
      params: { threadId: 'thr_123' },
    });
    expect(req.method).toBe('threads.delete');
    expect(
      RpcRequestSchema.safeParse({
        id: 'del-2',
        method: 'threads.delete',
        params: { threadId: '' },
      }).success,
    ).toBe(false);

    expect(ThreadDeleteResultSchema.parse({ threadId: 'thr_123' })).toEqual({
      threadId: 'thr_123',
    });
    expect(ThreadDeleteResultSchema.safeParse({}).success).toBe(false);

    const event = RpcServerEventSchema.parse({
      kind: 'thread.deleted',
      projectId: 'proj_1',
      threadId: 'thr_123',
    });
    expect(event).toEqual({
      kind: 'thread.deleted',
      projectId: 'proj_1',
      threadId: 'thr_123',
    });
    expect(
      RpcServerEventSchema.safeParse({ kind: 'thread.deleted', projectId: 'proj_1' }).success,
    ).toBe(false);
  });

  it('validates threads.retryTurn, threads.editMessage, threads.regenerateReply, ThreadTurnRestartResult, and thread.updated event', () => {
    const activeView = ActiveViewContextSchema.parse({
      kind: 'artifact',
      artifactId: 'art_1',
    });

    const retryMinimal = RpcRequestSchema.parse({
      id: 'retry-1',
      method: 'threads.retryTurn',
      params: { threadId: 'thr_1', providerId: 'opencode' },
    });
    expect(retryMinimal).toEqual({
      id: 'retry-1',
      method: 'threads.retryTurn',
      params: { threadId: 'thr_1', providerId: 'opencode' },
    });

    const retryFull = RpcRequestSchema.parse({
      id: 'retry-2',
      method: 'threads.retryTurn',
      params: {
        threadId: 'thr_1',
        providerId: 'antigravity_cli',
        model: '  gemini-4-neon-high  ',
        activeView,
      },
    });
    expect(retryFull).toEqual({
      id: 'retry-2',
      method: 'threads.retryTurn',
      params: {
        threadId: 'thr_1',
        providerId: 'antigravity_cli',
        model: 'gemini-4-neon-high',
        activeView,
      },
    });

    const editValid = RpcRequestSchema.parse({
      id: 'edit-1',
      method: 'threads.editMessage',
      params: {
        threadId: 'thr_1',
        messageId: 'msg_1',
        content: '  Revised question  ',
        providerId: 'opencode',
        model: 'gpt-4.1',
        activeView,
      },
    });
    expect(editValid).toEqual({
      id: 'edit-1',
      method: 'threads.editMessage',
      params: {
        threadId: 'thr_1',
        messageId: 'msg_1',
        content: 'Revised question',
        providerId: 'opencode',
        model: 'gpt-4.1',
        activeView,
      },
    });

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

    const regenMinimal = RpcRequestSchema.parse({
      id: 'regen-1',
      method: 'threads.regenerateReply',
      params: {
        threadId: 'thr_1',
        messageId: 'msg_2',
        providerId: 'opencode',
      },
    });
    expect(regenMinimal).toEqual({
      id: 'regen-1',
      method: 'threads.regenerateReply',
      params: {
        threadId: 'thr_1',
        messageId: 'msg_2',
        providerId: 'opencode',
      },
    });

    const regenFull = RpcRequestSchema.parse({
      id: 'regen-2',
      method: 'threads.regenerateReply',
      params: {
        threadId: 'thr_1',
        messageId: 'msg_2',
        providerId: 'claude_code',
        model: 'sonnet',
        activeView,
      },
    });
    expect(regenFull).toEqual({
      id: 'regen-2',
      method: 'threads.regenerateReply',
      params: {
        threadId: 'thr_1',
        messageId: 'msg_2',
        providerId: 'claude_code',
        model: 'sonnet',
        activeView,
      },
    });

    const userMessage = {
      id: 'msg_1',
      threadId: 'thr_1',
      role: 'user' as const,
      content: 'Revised question',
      captureIds: [],
      pictures: {},
      drawingIds: [],
      artifactIds: [],
      steps: [],
      quizRef: null,
      answerRef: null,
      workRef: null,
      reports: [],
      skillId: null,
      citedResourceId: null,
      turnId: 'turn_2',
      stopReason: null,
      createdAt: '2026-12-21T14:00:00.000Z',
    };
    const detail = {
      thread: {
        id: 'thr_1',
        projectId: 'proj_1',
        scope: 'project' as const,
        title: 'Eigenvalues',
        resourceId: null,
        pageNum: null,
        pinned: false,
        providerSessionId: null,
        providerId: 'opencode' as const,
        ai: null,
        captureCount: 0,
        messageCount: 0,
        parentThreadId: null,
        parentMessageId: null,
        quote: null,
        createdAt: '2026-12-21T13:00:00.000Z',
        updatedAt: '2026-12-21T14:00:00.000Z',
      },
      messages: [userMessage],
      captures: [],
      queuedCaptureIds: [],
    };

    const restartResult = ThreadTurnRestartResultSchema.parse({
      turnId: 'turn_2',
      userMessage,
      detail,
    });
    expect(restartResult).toEqual({
      turnId: 'turn_2',
      userMessage,
      detail,
    });
    expect(
      ThreadTurnRestartResultSchema.safeParse({
        turnId: 'turn_2',
        userMessage,
      }).success,
    ).toBe(false);

    const updatedEvent = RpcServerEventSchema.parse({
      kind: 'thread.updated',
      threadId: 'thr_1',
      detail,
    });
    expect(updatedEvent).toEqual({
      kind: 'thread.updated',
      threadId: 'thr_1',
      detail,
    });
    expect(
      RpcServerEventSchema.safeParse({
        kind: 'thread.updated',
        threadId: 'thr_1',
      }).success,
    ).toBe(false);
  });
});
