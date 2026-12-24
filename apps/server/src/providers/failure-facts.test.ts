import { expect, it } from 'vite-plus/test';
import { failureFacts } from './failure-facts.ts';
import { turnErrorNotice } from './turn-notice.ts';

const facts = (said: string) =>
  failureFacts('claude_code', {
    code: 'provider_error',
    message: said,
    notice: turnErrorNotice('provider_error', 'Claude', said),
  });

it('says which kind of failure it was', () => {
  expect(facts('API Error: 529 {"type":"error","error":{"type":"overloaded_error"}}')).toBe(
    'claude_code, provider_error, status 529, overloaded_error',
  );
  expect(facts('agy exited with code 1: read ECONNRESET')).toBe(
    'claude_code, provider_error, exit code 1, ECONNRESET',
  );
  expect(facts('Codex request "turn/start" timed out after 30000ms')).toBe(
    'claude_code, provider_error, timed out',
  );
});

it('keeps nothing of what a service says in sentences, which can be a part of the chat', () => {
  const said =
    'Dear Leila, your thesis on grief in chapter 4 breaks off here. SIGNAL error on page 412 sk-ant-123456 leila@example.com /home/leila/Thesis.pdf my_secret_error';
  expect(facts(said)).toBe('claude_code, provider_error');
});
