import {
  PROJECT_SETUP_SKILL,
  type ThreadDetailResult,
  type ThreadMessage,
  WORK_SKILL_ID,
} from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import {
  findRegeneratableReply,
  findUnansweredMessage,
  mergeRewoundThreadDetail,
} from './chat-restart.ts';

function msg(overrides: Partial<ThreadMessage>): ThreadMessage {
  return {
    id: 'msg_1',
    threadId: 'thr_1',
    role: 'user',
    content: 'Q',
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
    turnId: 'turn_1',
    stopReason: null,
    createdAt: '2026-12-21T10:00:00.000Z',
    ...overrides,
  };
}

function detail(messages: ThreadMessage[]): ThreadDetailResult {
  return {
    thread: {
      id: 'thr_1',
      projectId: 'proj_1',
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
      providerSessionId: null,
      providerId: 'opencode',
      ai: null,
      captureCount: 0,
      messageCount: 0,
      parentThreadId: null,
      parentMessageId: null,
      quote: null,
      createdAt: '2026-12-21T10:00:00.000Z',
      updatedAt: '2026-12-21T10:00:00.000Z',
    },
    messages,
    captures: [],
    queuedCaptureIds: [],
  };
}

describe('mergeRewoundThreadDetail', () => {
  const q1 = msg({ id: 'u1', content: 'Q1', turnId: 'turn_1' });
  const a1 = msg({ id: 'a1', role: 'assistant', content: 'A1', turnId: 'turn_1' });
  const q2 = msg({ id: 'u2', content: 'Q2 edited', turnId: 'turn_9' });

  it('drops the discarded messages', () => {
    const stale = detail([
      q1,
      a1,
      msg({ id: 'u2', content: 'Q2' }),
      msg({ id: 'a2', role: 'assistant', turnId: 'turn_2' }),
    ]);
    const rewound = detail([q1, a1, q2]);
    expect(mergeRewoundThreadDetail(stale, rewound).messages.map((m) => m.id)).toEqual([
      'u1',
      'a1',
      'u2',
    ]);
    expect(mergeRewoundThreadDetail(stale, rewound).messages[2]?.content).toBe('Q2 edited');
  });

  it('keeps a reply to the re-run turn that arrived before the result', () => {
    const fastReply = msg({ id: 'a9', role: 'assistant', content: 'New', turnId: 'turn_9' });
    const cached = detail([q1, a1, q2, fastReply]);
    expect(
      mergeRewoundThreadDetail(cached, detail([q1, a1, q2])).messages.map((m) => m.id),
    ).toEqual(['u1', 'a1', 'u2', 'a9']);
  });

  it('uses the rewound chat as-is when nothing was cached', () => {
    const rewound = detail([q1]);
    expect(mergeRewoundThreadDetail(undefined, rewound)).toBe(rewound);
  });
});

describe('findUnansweredMessage / findRegeneratableReply', () => {
  const q = msg({ id: 'u1' });
  const a = msg({ id: 'a1', role: 'assistant' });

  it('finds the last learner message only when it has no reply', () => {
    expect(findUnansweredMessage([])).toBeNull();
    expect(findUnansweredMessage([q])?.id).toBe('u1');
    expect(findUnansweredMessage([q, a])).toBeNull();
  });

  it('retries the start of a setup, but not a look at files that came in later', () => {
    const unspoken = msg({ id: 'u0', content: '', skillId: PROJECT_SETUP_SKILL });
    expect(findUnansweredMessage([unspoken])?.id).toBe('u0');
    expect(findUnansweredMessage([unspoken, a, unspoken])).toBeNull();
  });

  it('retries each time the tutor begins by itself in the chat of what they work on', () => {
    const unspoken = msg({ id: 'u0', content: '', skillId: WORK_SKILL_ID });
    expect(findUnansweredMessage([unspoken, a, unspoken])?.id).toBe('u0');
  });

  it('finds the latest reply only when a question precedes it', () => {
    expect(findRegeneratableReply([q, a])?.id).toBe('a1');
    expect(findRegeneratableReply([q])).toBeNull();
    expect(findRegeneratableReply([a])).toBeNull();
  });
});
