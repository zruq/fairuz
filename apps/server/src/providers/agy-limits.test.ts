import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { agyLimitNotice, agySafeLength, classifyAgyError } from './agy-limits.ts';

/** As `1.6.4` wrote it on 2026-12-26, with the empty line before and after. */
const NOTICE =
  '\n⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 8m46s.\n';
const SAID = NOTICE.trim().slice(2);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-26T10:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the notice of a limit in a reply of Antigravity', () => {
  it('is found when it is all there is, and after what the tutor wrote', () => {
    expect(agyLimitNotice(NOTICE)).toEqual({ before: '', said: SAID });
    expect(agyLimitNotice(`سأقرأ الآن جميع الصفحات.${NOTICE}`)).toEqual({
      before: 'سأقرأ الآن جميع الصفحات.',
      said: SAID,
    });
    for (const line of [
      'Individual quota reached.',
      'Individual quota reached. Resets in 2h44m5s.',
      'Third-party quota reached. Please use another model. Resets in 45s.',
    ]) {
      expect(agyLimitNotice(`⚠ ${line}`)).toEqual({ before: '', said: line });
    }
  });

  it.each([
    'You have used up your quota. Your rate limit resets in 2 hours.',
    'Individual quota reached. Resets in 8m46s.',
    `The line “${NOTICE.trim()}” means that your plan is used up.`,
    // It goes on after the notice, on the same line or the next.
    '⚠ Individual quota reached. This is what Antigravity says when your plan is used up.',
    '⚠ Individual quota reached means that your plan is used up.',
    `This is what you saw:\n${NOTICE}\nIt goes away by itself.`,
    `> ${NOTICE.trim()}`,
    `\`\`\`\n${NOTICE.trim()}\n\`\`\``,
    `- ${NOTICE.trim()}`,
    '⚠ Fishing quotas: once the quota is reached, the season ends.',
    '⚠ Import quota reached. The price rises to P1.',
    '⚠ HTTP 429 is the code of a rate limit.',
    '',
  ])('is not %j', (answer) => {
    expect(agyLimitNotice(answer)).toBeNull();
  });

  it('is held back while it comes in, and nothing else is for long', () => {
    const before = 'I will read the chapter.';
    const text = before + NOTICE;
    for (let end = before.length + 1; end <= text.length; end++) {
      expect(agySafeLength(text.slice(0, end))).toBeLessThanOrEqual(before.length + 1);
    }
    expect(agySafeLength(text.trimEnd())).toBe(before.length);
    for (const answer of ['⚠ In', '⚠ Individual quota reached.']) {
      expect(agySafeLength(answer)).toBe(0);
      expect(agySafeLength(`${answer}\nSo wait.`)).toBe(`${answer}\nSo wait.`.length);
    }
    expect(agySafeLength('⚠ Careful: divide by n')).toBe('⚠ Careful: divide by n'.length);
  });
});

describe('an error of Antigravity', () => {
  it('says what it is about and when a limit resets', () => {
    const logged =
      'transport error (ResourceExhausted, HTTP 429): Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 8m45s.: RESOURCE_EXHAUSTED (code 429): Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 8m45s.';
    expect(classifyAgyError(logged)).toEqual({
      code: 'quota_exceeded',
      resetsAt: '2026-12-26T10:08:45.000Z',
    });
    expect(classifyAgyError('Individual quota reached. Resets in 120h0m1.5s.').resetsAt).toBe(
      '2026-12-31T10:00:01.500Z',
    );
  });

  it.each([
    ['quota_exceeded', "You've reached your quota limit."],
    ['quota_exceeded', 'You exceeded your current quota, please check your plan.'],
    ['quota_exceeded', 'You have exhausted your capacity. Your quota will reset after 2h.'],
    ['quota_exceeded', 'code: insufficient_quota'],
    ['rate_limited', 'transport error (HTTP 429): slow down'],
    ['rate_limited', 'Error 429, Message: Resource has been exhausted, Status: RESOURCE_EXHAUSTED'],
    ['rate_limited', '429 Too Many Requests'],
    ['rate_limited', 'rate limit hit'],
    ['auth_error', 'Error 401, Message: no, Status: 401'],
    ['auth_error', 'UNAUTHENTICATED (code 401): sign in again'],
    ['auth_error', 'Run agy login first'],
    // Numbers that are no status, and the quota of a disk.
    ['provider_error', 'The model stopped. Resets in 429m.'],
    ['provider_error', 'Could not read page 429 of the file'],
    ['provider_error', 'Could not read page 401 of the file'],
    ['provider_error', 'agy acp exited unexpectedly with code 1: write log: disk quota exceeded'],
  ])('is %s: %s', (code, said) => {
    expect(classifyAgyError(said)).toEqual({ code });
  });
});
