import { isCutOff } from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';

it('knows the length limit in the words of every provider', () => {
  expect(['max_tokens', 'MAX_TOKENS', 'length'].every(isCutOff)).toBe(true);
  expect([null, 'end_turn', 'STOP', 'cancelled', 'skill_completed'].some(isCutOff)).toBe(false);
});
