import {
  SERVER_MESSAGE_PARAMS,
  serverMessage,
  type ServerMessageCode,
  type SkillDefinition,
} from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { activateLocale } from '../i18n/i18n.ts';
import {
  messageDisplayContent,
  noteDisplayTitle,
  skillText,
  threadDisplayTitle,
} from './default-titles.ts';
import { whiteboards } from '../plugins/testing/ours.ts';
import {
  describeServerMessage,
  RpcError,
  serverMessageText,
  threadErrorFrom,
} from './server-messages.ts';

/** Two sets of params for every code, so each optional sentence shows in one of them. */
const SAMPLES: Record<string, [unknown, unknown]> = {
  provider: ['Claude', 'Claude'],
  tool: ['Codex', 'Codex'],
  account: ['ChatGPT', 'ChatGPT'],
  path: ['/books/a.pdf', '/books/a.pdf'],
  files: ['a.txt', 'a.txt, b.txt'],
  pageNum: [9, 9],
  pageCount: [3, 3],
  page: [2, 2],
  maxMb: [10, 10],
  requiredMb: [900, null],
  availableMb: [120, null],
  neededGb: [2, 2],
  steps: [1, 3],
  count: [1, 3],
  model: ['ollama/qwen3', 'ollama/qwen3'],
  version: ['1.2.3', null],
  found: ['1.2.3', '1.2.3'],
  oldest: ['1.3.0', '1.3.0'],
  downloadMb: [200, null],
  exitCode: [1, null],
  pdfs: [1, 3],
  pages: [12, 120],
  scanned: [1, 0],
  rtl: [1, 0],
  providerFailed: [true, false],
  note: ['project', 'everywhere'],
  resetsAt: [new Date(Date.now() + 3_600_000).toISOString(), undefined],
};
const codes = Object.keys(SERVER_MESSAGE_PARAMS) as ServerMessageCode[];

function sample(code: ServerMessageCode, variant: 0 | 1) {
  const names = Object.keys(SERVER_MESSAGE_PARAMS[code].shape);
  const params = Object.fromEntries(names.map((name) => [name, SAMPLES[name]?.[variant]]));
  return { code, params, message: 'ENGLISH FALLBACK' };
}

afterEach(() => activateLocale('en'));

describe('server messages in the interface language', () => {
  it('has words for every code in every language', () => {
    for (const variant of [0, 1] as const) {
      for (const code of codes) {
        const message = sample(code, variant);
        const texts = (['en', 'fr', 'ar'] as const).map((locale) => {
          activateLocale(locale);
          return describeServerMessage(message);
        });
        for (const text of texts) {
          expect(text, code).not.toContain('ENGLISH FALLBACK');
          expect(text, code).not.toMatch(/undefined|null|[{}]/);
        }
        expect(new Set(texts).size, code).toBe(3);
        expect(texts[2], code).toMatch(/\p{Script=Arabic}/u);
      }
    }
  });

  it('falls back to the server’s English for a code or params it does not know', () => {
    activateLocale('fr');
    expect(describeServerMessage({ code: 'later', params: {}, message: 'New.' })).toBe('New.');
    expect(describeServerMessage({ code: 'turn_failed', params: {}, message: 'Bad.' })).toBe(
      'Bad.',
    );
  });

  it('keeps raw detail as it is, under the message or apart from it', () => {
    activateLocale('fr');
    const notice = serverMessage('chat_not_found', {}, 'Thread not found', 'thr_1');
    const text = describeServerMessage(notice);
    expect(text).not.toBe('Thread not found');
    expect(serverMessageText(notice)).toBe(`${text}\nthr_1`);
    const err = new RpcError(notice);
    expect(err.message).toBe(`${text}\nthr_1`);
    expect(threadErrorFrom(err, 'fallback')).toEqual({
      text,
      notice,
      detail: 'thr_1',
      isFault: true,
    });
    expect(threadErrorFrom('odd', 'fallback')).toEqual({
      text: 'fallback',
      detail: null,
      isFault: true,
    });
  });
});

describe('when a limit resets', () => {
  /** The clock of whoever reads it, wherever this test runs. */
  const at = (day: number, hour: number, minute: number, second = 0) =>
    new Date(2026, 11, day, hour, minute, second).getTime();
  const said = (code: ServerMessageCode, resetsAt: number, now: number, locale = 'fr') => {
    activateLocale(locale as 'fr');
    const params = { provider: 'Claude', resetsAt: new Date(resetsAt).toISOString() };
    return describeServerMessage({ code, params, message: 'ENGLISH FALLBACK' }, now);
  };

  it('is told in the time and the language of the learner', () => {
    const today = [at(28, 14, 5), at(28, 11, 0)] as const;
    expect(said('turn_quota_exceeded', ...today)).toBe(
      'Vous avez atteint votre limite d’utilisation Claude. Elle sera réinitialisée à 14:05. Réessayez à ce moment-là ou changez de fournisseur.',
    );
    expect(said('turn_quota_exceeded', ...today, 'en').replace(/\s/gu, ' ')).toBe(
      'You’ve reached your Claude usage limit. It resets at 2:05 PM. Try again then, or switch provider.',
    );
    expect(said('turn_quota_exceeded', ...today, 'ar')).toContain('2:05');
    expect(said('opencode_quota_exceeded', ...today)).toContain('à 14:05');
    expect(said('opencode_rate_limited', ...today)).toMatch(/Réessayez à 14:05\.$/u);
    // Where it is not known, the words are as they were.
    activateLocale('en');
    const unknown = { code: 'turn_quota_exceeded', params: { provider: 'Claude' }, message: '' };
    expect(describeServerMessage(unknown)).toBe(
      'You’ve reached your Claude usage limit. Try again after it resets, or switch provider.',
    );
  });

  it('is told with the day when that is another one', () => {
    const tomorrow = [at(29, 0, 15), at(28, 23, 50)] as const;
    const day = 'mardi 29 décembre à 0:15';
    expect(said('turn_quota_exceeded', ...tomorrow)).toContain(`réinitialisée le ${day}.`);
    expect(said('opencode_quota_exceeded', ...tomorrow)).toContain(`réinitialisée le ${day}.`);
    expect(said('opencode_rate_limited', ...tomorrow)).toContain(`Réessayez le ${day}.`);
    expect(said('turn_quota_exceeded', ...tomorrow, 'en')).toContain('Tuesday, December 29');
    expect(said('turn_quota_exceeded', ...tomorrow, 'ar')).toContain('الثلاثاء');
  });

  it('is the next minute, when the limit no longer holds', () => {
    expect(said('turn_quota_exceeded', at(28, 14, 4, 20), at(28, 14, 0))).toContain('à 14:05');
    // Which can be the next day.
    expect(said('turn_quota_exceeded', at(28, 23, 59, 30), at(28, 23, 0))).toContain(
      'mardi 29 décembre à 0:00',
    );
  });

  it('is not told as if it were to come once it is over', () => {
    const over = [at(28, 14, 5), at(28, 14, 5)] as const;
    expect(said('turn_quota_exceeded', ...over)).toBe(
      'Vous avez atteint votre limite d’utilisation Claude. Elle devrait déjà être réinitialisée. Réessayez.',
    );
    expect(said('opencode_quota_exceeded', ...over)).toMatch(/réinitialisée\. Réessayez\.$/u);
    expect(said('opencode_rate_limited', ...over)).toMatch(/Réessayez dans un instant\.$/u);
  });
});

describe('names and texts Fairuz stores in English', () => {
  it('translates default names and leaves the learner’s alone', () => {
    const { displayTitle } = whiteboards.items!.board!;
    const board = (title: string) => displayTitle({ title, inNote: false });
    const sketch = (title: string) => displayTitle({ title, inNote: true });
    const note = (title: string) => noteDisplayTitle({ title, anchor: null });
    const chat = (title: string) =>
      threadDisplayTitle({ title, scope: 'project', resourceId: null, pageNum: null });
    expect([board('Whiteboard 2'), note('Notes'), chat('New chat')]).toEqual([
      'Whiteboard 2',
      'Notes',
      'New chat',
    ]);
    activateLocale('fr');
    expect(board('Whiteboard')).toBe('Tableau blanc');
    expect(board('Whiteboard 2')).toBe('Tableau blanc 2');
    expect(chat('New chat')).toBe('Nouvelle discussion');
    expect(chat('Side chat')).toBe('Aparté');
    expect(board('Whiteboard ideas')).toBe('Whiteboard ideas');
    expect([sketch('Sketch'), sketch('Whiteboard 2')]).toEqual(['Croquis', 'Whiteboard 2']);
    expect(note('Limits')).toBe('Limits');
    expect(chat('Limits, p. 3')).toBe('Limits, p. 3');
    activateLocale('ar');
    expect(
      threadDisplayTitle({ title: 'Limits, p. 3', scope: 'anchor', resourceId: 'r1', pageNum: 3 }),
    ).toMatch(/^Limits، ص/);
  });

  it('translates only the replies Fairuz wrote', () => {
    activateLocale('fr');
    const base = { role: 'assistant' as const, artifactIds: ['a'], stopReason: 'end_turn' };
    const own = messageDisplayContent({ ...base, content: 'Saved 1 study artifact.' });
    expect(own).not.toContain('Saved');
    expect(messageDisplayContent({ ...base, content: 'Voilà.' })).toBe('Voilà.');
  });

  it('uses a Skill’s own translation, then its English', () => {
    const skill = glossary({ message: 'List the terms.' });
    const inEnglish = { label: 'Glossary', description: 'Key terms.', message: 'List the terms.' };
    expect(skillText(skill)).toEqual(inEnglish);
    activateLocale('fr');
    expect(skillText(skill)).toEqual({ ...inEnglish, label: 'Glossaire' });
    activateLocale('ar');
    expect(skillText(skill)).toEqual(inEnglish);
  });

  it('says a Skill’s label when it has no message', () => {
    const skill = glossary({});
    expect(skillText(skill).message).toBe('Glossary');
    activateLocale('fr');
    expect(skillText(skill).message).toBe('Glossaire');
  });
});

function glossary(more: Partial<SkillDefinition['frontmatter']>): SkillDefinition {
  return {
    frontmatter: {
      id: 'x',
      name: 'Glossary',
      description: 'Key terms.',
      primitive: 'thread',
      schemaVersion: 1,
      fr: { name: 'Glossaire' },
      ...more,
    },
    pack: 'core',
    updatedAt: '2026-12-21T00:00:00.000Z',
    body: 'Prompt',
    filePath: 'x.md',
  };
}
